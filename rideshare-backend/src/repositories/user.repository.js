// src/repositories/user.repository.js
// SQL for the `users` table only. No HTTP, no business rules.

import pool from "../config/db.js";

export async function create({ rollNo, name, email, passwordHash, gender, year, contactNumber }) {
  const { rows } = await pool.query(
    `INSERT INTO users (roll_no, name, email, password, gender, year, contact_number)
     VALUES ($1,$2,$3,$4,$5,$6,$7)
     RETURNING uid, roll_no, name, email, gender, year, contact_number`,
    [rollNo, name, email, passwordHash, gender, year, contactNumber]
  );
  return rows[0];
}

// Returns the full row INCLUDING the password hash (the service needs it to
// compare) or null. The service is responsible for never sending it out.
export async function findByEmail(email) {
  const { rows } = await pool.query(
    `SELECT uid, roll_no, name, email, password, gender, year, contact_number
     FROM users WHERE email = $1 LIMIT 1`,
    [email]
  );
  return rows[0] ?? null;
}

// Postgres error 23505 = unique_violation (duplicate roll_no or email).
// Kept here so the pg-specific code doesn't leak into the service.
export function isUniqueViolation(err) {
  return err?.code === "23505";
}

// `SELECT gender FROM users WHERE uid=$1` was duplicated 3x in the old
// server.js (create-trip's FEMALE_ONLY guard, search-groups' viewer-gender
// filter, join-group's FEMALE_ONLY guard). Consolidated here, as flagged in
// the Phase 1 report. Returns the raw column value (e.g. "M", "F", or null),
// uppercased by the caller as the old code did at each call site.
export async function findGenderByUid(uid) {
  const { rows } = await pool.query(`SELECT gender FROM users WHERE uid=$1`, [uid]);
  return rows[0]?.gender ?? null;
}

// Added in Phase 5 (recommendation integration). The only unavoidable
// Auth-area touch that phase required: recommend_for_seeker_with_degrees()
// in algo.py identifies the seeker by roll_no, not uid, but requireAuth only
// gives the Node side a uid (from the JWT). Rather than change algo.py's
// parameter contract (forbidden — "do not redesign the algorithm"), this
// does the uid->roll_no lookup on the Node side. Read-only, no behavior
// change to auth itself.
export async function findRollNoByUid(uid) {
  const { rows } = await pool.query(`SELECT roll_no FROM users WHERE uid=$1`, [uid]);
  return rows[0]?.roll_no ?? null;
}
