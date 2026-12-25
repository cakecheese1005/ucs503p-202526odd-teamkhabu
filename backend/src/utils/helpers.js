// src/utils/helpers.js

// parseInt with a fallback for non-numeric input.
export function safeInt(v, defVal = null) {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : defVal;
}

// Postgres INT is 4 bytes. Out-of-range ids are rejected as 400s instead of
// reaching a query and surfacing as a 500.
export const PG_INT_MAX = 2147483647;
export const PG_INT_MIN = -2147483648;
export function isPgInt(n) {
  return Number.isInteger(n) && n >= PG_INT_MIN && n <= PG_INT_MAX;
}

// Strips anything
// that isn't a letter/dot/hyphen/space, collapses whitespace, trims.
export function normalizeCityName(s) {
  if (!s) return null;
  return String(s).replace(/[^a-zA-Z.\-\s]/g, "").replace(/\s+/g, " ").trim();
}

// Express 4 does not catch rejected promises from async handlers.
// This wrapper forwards them to next(err) so errorHandler.js sees them,
// which is what lets controllers stay free of try/catch.
export function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}
