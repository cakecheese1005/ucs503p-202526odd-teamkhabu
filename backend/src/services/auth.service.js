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

// TODO: DB expiry is hardcoded to 30 days and ignores REFRESH_TOKEN_EXPIRES
// (which only sets the JWT's own exp). Derive both from one setting.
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

  // Fire-and-forget: registration never waits on or fails because of the
  // recommender.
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

// Checks: valid JWT -> type is "refresh" -> exists in DB -> not expired.
// On success the token is rotated: the old one is deleted and a new
// access + refresh pair is issued, so each refresh token works only once.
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
    // pair (fail-closed).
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

// Revokes every refresh token of the authenticated user (uid from the access
// token), not just the one sent in the body. A client holding a stale,
// already-rotated token could otherwise "log out" without revoking the live one.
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
