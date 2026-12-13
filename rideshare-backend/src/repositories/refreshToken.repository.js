// src/repositories/refreshToken.repository.js
// SQL for the `refresh_tokens` table only.
//
// Phase 6 (Section C): this table's `token` column used to store the raw
// refresh-token JWT in plaintext — verified directly (findByToken/save both
// took the literal bearer token). Anyone with read access to the database
// (a backup, a misconfigured replica, a different vulnerability entirely)
// could lift live refresh tokens straight out of it and use them. Fixed by
// storing a SHA-256 hash of the token instead; the column name/type/PK are
// unchanged (still `token TEXT PRIMARY KEY`), only what's written into it
// changed, so NO schema migration (ALTER TABLE) is required — see the
// Phase 6 report, Section I, for what happens to rows written before this
// change. A refresh token is a high-entropy random bearer value (not a
// low-entropy user-chosen secret like a password), so a fast cryptographic
// hash (SHA-256) is the appropriate tool here, not bcrypt — bcrypt's
// deliberate slowness defends against guessing a short password, which
// does not apply to a 100+ bit random token and would only add needless
// per-request latency.

import pool from "../config/db.js";
import crypto from "node:crypto";

export function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

// Idempotent; same statement the old server.js ran at startup.
export async function ensureRefreshTokensTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS refresh_tokens (
      token TEXT PRIMARY KEY,
      uid INT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT now(),
      expires_at TIMESTAMPTZ
    );
  `);
}

// `token` is the raw JWT; only its hash is ever written to the DB.
export async function save({ token, uid, expiresAt }) {
  await pool.query(
    `INSERT INTO refresh_tokens (token, uid, expires_at) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
    [hashToken(token), uid, expiresAt]
  );
}

export async function findByToken(token) {
  const { rows } = await pool.query(
    `SELECT token, uid, expires_at FROM refresh_tokens WHERE token = $1 LIMIT 1`,
    [hashToken(token)]
  );
  return rows[0] ?? null;
}

export async function deleteByToken(token) {
  await pool.query(`DELETE FROM refresh_tokens WHERE token = $1`, [hashToken(token)]);
}

// ---------------------------------------------------------------------
// Phase 7.7 (Section B): transactional variants, used together with
// lockUserTx() below to close a confirmed gap — see auth.service.js's
// refreshAccessToken() and logout() for the full reasoning. Each of these
// takes an already-connected `client` (from pool.connect(), mid-transaction)
// rather than using the shared `pool` directly, exactly the pattern already
// established in group.service.js/group.repository.js for join/leave/delete.
// ---------------------------------------------------------------------

// Serializes concurrent refresh/logout calls for the SAME uid. A Postgres
// advisory lock (not a row lock) is used because the operation that most
// needs protecting — logout revoking every session for a user — has no
// single row to lock: it may delete zero, one, or many rows, and a brand
// new row can be INSERTed by a concurrent, in-flight refresh at any point.
// `pg_advisory_xact_lock` is held for the rest of the transaction and
// released automatically on COMMIT/ROLLBACK — no separate unlock call, no
// risk of a leaked lock if the request crashes mid-flight.
export async function lockUserTx(client, uid) {
  await client.query(`SELECT pg_advisory_xact_lock($1)`, [uid]);
}

export async function findByTokenTx(client, token) {
  const { rows } = await client.query(
    `SELECT token, uid, expires_at FROM refresh_tokens WHERE token = $1 LIMIT 1`,
    [hashToken(token)]
  );
  return rows[0] ?? null;
}

// Returns the number of rows actually deleted (0 means someone else —
// a concurrent logout, a concurrent refresh — already consumed this exact
// token since it was looked up). Callers MUST check this instead of
// assuming the delete succeeded.
export async function deleteByTokenTx(client, token) {
  const { rowCount } = await client.query(`DELETE FROM refresh_tokens WHERE token = $1`, [
    hashToken(token),
  ]);
  return rowCount;
}

export async function saveTx(client, { token, uid, expiresAt }) {
  await client.query(
    `INSERT INTO refresh_tokens (token, uid, expires_at) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
    [hashToken(token), uid, expiresAt]
  );
}

// Revokes every refresh-token session belonging to `uid`, regardless of
// which specific token (if any) the caller presented. Returns the number
// of sessions revoked. Used by logout() — see auth.service.js.
export async function deleteAllForUserTx(client, uid) {
  const { rowCount } = await client.query(`DELETE FROM refresh_tokens WHERE uid = $1`, [uid]);
  return rowCount;
}
