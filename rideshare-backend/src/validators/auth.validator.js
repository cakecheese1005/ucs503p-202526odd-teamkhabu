// src/validators/auth.validator.js
//
// Request-shape checks moved verbatim from the old route handlers
// (same rules, same order, same messages). Each function returns the
// cleaned values or throws a 400 AppError.

import { badRequest } from "../utils/errors.js";
import { safeInt } from "../utils/helpers.js";

export function validateRegister(body) {
  const raw = body || {};
  const name = String(raw.name || "").trim();
  const rollNo = String(raw.rollNo || "").trim();
  const email = String(raw.email || "").trim().toLowerCase();
  const password = String(raw.password || "");
  const gender = raw.gender ? String(raw.gender).toUpperCase() : null;
  const year = safeInt(raw.year, null);
  const contactNumber = raw.contact_number ? String(raw.contact_number).trim() : null;

  if (!name || !rollNo || !email || !password)
    throw badRequest("name, rollNo, email and password required");
  if (!/@thapar\.edu$/i.test(email))
    throw badRequest("please use your thapar.edu email");
  if (gender && !["M", "F"].includes(gender))
    throw badRequest("gender must be 'M' or 'F'");
  if (year !== null && (year < 1 || year > 6))
    throw badRequest("year must be between 1 and 6");
  if (password.length < 8)
    throw badRequest("password must be at least 8 characters");
  // Phase 6 (Section E): bounds matching each column's actual width in
  // schema.sql (name/email VARCHAR(256), roll_no VARCHAR(64),
  // contact_number VARCHAR(32)) — none existed before. A value exceeding
  // its column's width reached `INSERT INTO users (...)` and failed with
  // Postgres's own "value too long for type character varying(N)" error,
  // uncaught by register()'s catch block (which only special-cases the
  // unique-violation code), falling through to a generic 500. VERIFIED
  // live: a 100,000-character name returned 500 before this fix. These
  // are the same limits the database would enforce anyway — this just
  // turns that into a clean 400 instead of a crash.
  if (name.length > 256) throw badRequest("name is too long");
  if (email.length > 256) throw badRequest("email is too long");
  if (rollNo.length > 64) throw badRequest("rollNo is too long");
  if (contactNumber && contactNumber.length > 32)
    throw badRequest("contact_number is too long");

  return { name, rollNo, email, password, gender, year, contactNumber };
}

export function validateLogin(body) {
  const { email, password } = body || {};
  if (!email || !password) throw badRequest("email and password required");
  // NOTE: the old login lower-cases but does NOT trim the email. Kept as-is.
  return { email: String(email).toLowerCase(), password: String(password) };
}

// Used by both /token/refresh and /logout.
export function validateRefreshToken(body) {
  const { refreshToken } = body || {};
  if (!refreshToken) throw badRequest("refreshToken required");
  return refreshToken;
}
