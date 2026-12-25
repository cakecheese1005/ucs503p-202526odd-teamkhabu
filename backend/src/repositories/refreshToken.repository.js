// SQL for the `refresh_tokens` table.
// Only a SHA-256 hash of each refresh token is stored, so a DB leak doesn't
// expose usable tokens.

import pool from "../config/db.js";
import crypto from "node:crypto";

export function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

// Idempotent; runs at startup.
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

// Transactional variants: take an already-connected `client` so they run
// inside the caller's transaction (used with lockUserTx below).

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
