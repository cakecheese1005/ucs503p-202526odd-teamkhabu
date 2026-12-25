// src/validators/auth.validator.js
//
// Request-shape checks. Each function returns the cleaned values or throws
// a 400 AppError.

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
  // Lengths match the column widths in db/schema.sql.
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
  // TODO: trim the email here too (register and login should normalize the same way).
  return { email: String(email).toLowerCase(), password: String(password) };
}

// Used by both /token/refresh and /logout.
export function validateRefreshToken(body) {
  const { refreshToken } = body || {};
  if (!refreshToken) throw badRequest("refreshToken required");
  return refreshToken;
}
