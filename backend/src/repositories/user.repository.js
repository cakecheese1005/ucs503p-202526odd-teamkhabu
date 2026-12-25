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

// Returns the raw gender column ("M", "F" or null).
export async function findGenderByUid(uid) {
  const { rows } = await pool.query(`SELECT gender FROM users WHERE uid=$1`, [uid]);
  return rows[0]?.gender ?? null;
}

// The recommender identifies users by roll_no; the JWT only carries uid.
export async function findRollNoByUid(uid) {
  const { rows } = await pool.query(`SELECT roll_no FROM users WHERE uid=$1`, [uid]);
  return rows[0]?.roll_no ?? null;
}
