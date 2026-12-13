// src/utils/helpers.js

// Same behaviour as the old safeInt() in server.js.
export function safeInt(v, defVal = null) {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : defVal;
}

// Phase 6 (Section E): Postgres INT/SERIAL columns are 4 bytes
// (-2147483648..2147483647). Before this helper existed, an out-of-range
// id (e.g. other_uid: 99999999999999, gid: 9999999999999) parsed fine as a
// JS number and was handed straight to a parameterized query, where
// Postgres itself rejected it ("value out of range for type integer") —
// an unhandled driver error that fell through to the generic 500 handler
// instead of a clean 400. Not a security hole (no data exposure, no SQL
// injection — the value was always bound as a parameter, never
// interpolated), just a robustness gap surfaced by Section E's "excessively
// large numbers" test. isPgInt() lets validators reject these as ordinary
// bad input before they ever reach the database.
export const PG_INT_MAX = 2147483647;
export const PG_INT_MIN = -2147483648;
export function isPgInt(n) {
  return Number.isInteger(n) && n >= PG_INT_MIN && n <= PG_INT_MAX;
}

// Same behaviour as the old normalizeCityName() in server.js: strips anything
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
