// src/services/auth.service.js
//
// Authentication business logic. No req/res, no SQL.
// Failures are thrown as AppError; the error middleware turns them into HTTP.

import bcrypt from "bcrypt";
import pool from "../config/db.js";
import { BCRYPT_ROUNDS } from "../config/env.js";
import {
  generateAccessToken,
  generateRefreshToken,
  verifyToken,
} from "../config/jwt.js";
import * as userRepo from "../repositories/user.repository.js";
import * as refreshTokenRepo from "../repositories/refreshToken.repository.js";
import { badRequest, unauthorized } from "../utils/errors.js";
import { invalidateRecommendationCache } from "./recommendationCache.service.js";

// Preserved from the old code: the DB expiry is a hardcoded 30 days and does
// NOT follow REFRESH_TOKEN_EXPIRES (which only controls the JWT's own exp).
const REFRESH_TOKEN_DB_TTL_MS = 1000 * 60 * 60 * 24 * 30;

// Create access + refresh tokens for a user and store the refresh token.
async function issueTokens(user) {
  const accessToken = generateAccessToken({ uid: user.uid, roll_no: user.roll_no });
  const refreshToken = generateRefreshToken({ uid: user.uid });

  await refreshTokenRepo.save({
    token: refreshToken,
    uid: user.uid,
    expiresAt: new Date(Date.now() + REFRESH_TOKEN_DB_TTL_MS),
  });

  return { accessToken, refreshToken };
}

export async function register(input) {
  const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);

  let user;
  try {
    user = await userRepo.create({
      rollNo: input.rollNo,
      name: input.name,
      email: input.email,
      passwordHash,
      gender: input.gender,
      year: input.year,
      contactNumber: input.contactNumber,
    });
  } catch (err) {
    if (userRepo.isUniqueViolation(err)) {
      throw badRequest("roll_no or email already exists");
    }
    throw err;
  }

  // Phase 5.2: fire-and-forget. Deliberately NOT awaited — registration
  // must never wait on, or fail because of, the Python recommendation
  // service being slow or down. invalidateRecommendationCache() is
  // guaranteed to never throw/reject (see its own file), and the .catch
  // here is just defensive insurance against that contract ever being
  // broken by a future edit.
  invalidateRecommendationCache("user_registered").catch(() => {});

  const tokens = await issueTokens(user);
  return { user, ...tokens };
}

export async function login({ email, password }) {
  const row = await userRepo.findByEmail(email);
  if (!row) throw unauthorized("invalid credentials");

  const match = await bcrypt.compare(password, row.password);
  if (!match) throw unauthorized("invalid credentials");

  const tokens = await issueTokens(row);

  // Build the public user explicitly so the password hash can never leak.
  const user = {
    uid: row.uid,
    roll_no: row.roll_no,
    name: row.name,
    email: row.email,
    gender: row.gender,
    year: row.year,
    contact_number: row.contact_number,
  };
  return { user, ...tokens };
}

// Four checks, in the old order plus one: JWT valid -> correct token TYPE
// (Phase 6, Section B) -> stored in DB -> not expired. On success the
// refresh token is ROTATED (Phase 6, Section C): the presented token is
// deleted and a brand-new access+refresh pair is issued, so a refresh token
// can only ever be used once. This is a deliberate, brief-required change
// to this endpoint's response shape — it now returns a NEW refreshToken as
// well as a new accessToken (previously: accessToken only). A client that
// ignores the extra field still gets a working accessToken; a client that
// doesn't adopt the new refreshToken will simply be unable to refresh again
// after its one remaining use. See the Phase 6 report, Section J, for why
// this is required rather than optional once rotation is implemented.
//
// Phase 7.7 (Section B): now runs inside a transaction holding a
// per-uid advisory lock (see refreshToken.repository.js's lockUserTx), so
// it can never interleave with a concurrent logout() for the same user in
// a way that would resurrect a session logout just revoked — see logout()
// below and the Phase 7.7 report for the exact race this closes.
export async function refreshAccessToken(refreshToken) {
  let payload;
  try {
    payload = verifyToken(refreshToken, "refresh");
  } catch {
    throw unauthorized("invalid refresh token");
  }
  // The refresh JWT's own payload carries uid (see generateRefreshToken
  // below) — read here, BEFORE touching the DB, so the advisory lock can be
  // taken immediately without an extra unlocked lookup first.
  const uid = payload.uid;

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await refreshTokenRepo.lockUserTx(client, uid);

    // Re-check under the lock: a concurrent logout() for this same uid may
    // have deleted this exact row between the client sending the request
    // and this transaction acquiring the lock. Any such logout has already
    // fully committed by the time we get the lock (it holds the same lock
    // while it runs), so this read is guaranteed up to date.
    const stored = await refreshTokenRepo.findByTokenTx(client, refreshToken);
    if (!stored) {
      await client.query("ROLLBACK");
      throw unauthorized("refresh token not found");
    }
    if (stored.expires_at && new Date(stored.expires_at) < new Date()) {
      await client.query("ROLLBACK");
      throw unauthorized("refresh token expired");
    }

    // Rotate: invalidate the presented token FIRST, then issue the new
    // pair, same fail-closed ordering as before.
    await refreshTokenRepo.deleteByTokenTx(client, refreshToken);

    const accessToken = generateAccessToken({ uid: stored.uid });
    const newRefreshToken = generateRefreshToken({ uid: stored.uid });
    await refreshTokenRepo.saveTx(client, {
      token: newRefreshToken,
      uid: stored.uid,
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_DB_TTL_MS),
    });

    await client.query("COMMIT");
    return { accessToken, refreshToken: newRefreshToken };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// Phase 6 (Section D) added an ownership check: a presented refreshToken
// had to belong to the caller (from the access token) before it could be
// deleted. Phase 7.6's audit then found the gap that check didn't close:
// if a token was rotated (R1 -> R2) and the client's next logout call still
// carried the now-stale R1, `findByToken(R1)` found nothing, logout()
// returned its idempotent no-op success, and R2 — the real, currently
// active session — was never touched. The client was told "logged out"
// while a real session kept working.
//
// Phase 7.7 fix (the smallest change that actually closes this): logout no
// longer looks anything up by the token value the client presents at all.
// It revokes every refresh-token session belonging to the AUTHENTICATED
// caller (`callerUid`, from their verified access token — requireAuth
// guarantees this is always set for this route), full stop. There is no
// longer a specific token hash for a race to go stale against, because
// nothing is looked up by hash any more. This is also a strictly STRONGER
// ownership guarantee than before: the old check still had to trust that
// the submitted token's owner matched the caller; the new one never
// consults the submitted token's owner at all; "whose sessions get revoked"
// is derived ONLY from the cryptographically verified access token, never
// from request-body content.
//
// Design choice, stated explicitly (the brief asked this be decided, not
// defaulted into): this revokes ALL of the caller's sessions/devices, not
// just "the one the client happened to name." This project has no
// multi-device session list anywhere in its UI for a user to pick "log out
// just this device" from, so partial revocation isn't a real feature this
// app offers today — and a logout that might still leave an unnamed
// session alive is exactly the bug being fixed. If per-device logout is
// ever wanted, it needs its own UI concept (named/listed sessions) before
// it needs a backend change.
//
// `refreshToken` is still required in the request body (the validator,
// and the request contract, are unchanged — see auth.validator.js) purely
// for backward/API-shape compatibility; its VALUE no longer determines
// what gets revoked.
//
// Returns the number of sessions actually revoked (0 is a normal, harmless
// case — e.g. calling logout twice in a row — and stays a 200 success, not
// an error; logout is idempotent exactly as before).
export async function logout(_refreshToken, callerUid) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Same per-uid advisory lock refreshAccessToken() takes — this is what
    // actually prevents the race described above: a refresh for this uid
    // that is concurrently mid-flight (past its own delete, not yet past
    // its insert) cannot commit a brand-new session while logout holds
    // this lock, and cannot have started past the lock at all unless it
    // already finished (and therefore the new row it left behind, if any,
    // is visible to — and will be deleted by — this DELETE).
    await refreshTokenRepo.lockUserTx(client, callerUid);
    const revoked = await refreshTokenRepo.deleteAllForUserTx(client, callerUid);
    await client.query("COMMIT");
    return { revoked };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
