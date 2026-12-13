// src/validators/connection.validator.js
//
// Pure parsing only. The actual accept/reject decision — "invalid other_uid"
// covers BOTH a missing/non-numeric value AND a self-connection attempt,
// with the same single error message for both cases in the legacy code —
// needs the authenticated uid too, so that combined check lives in
// connection.service.js (same split used for create-trip in Phase 2).

import { isPgInt } from "../utils/helpers.js";

// Legacy used raw parseInt(), not the safeInt() helper (which defaults to
// null) — preserved exactly: this can return NaN, and NaN is falsy, so the
// service's `!other` check catches it the same way.
//
// Phase 6 (Section E): two guards added, both still routing through the
// exact same `!other` 400 path every other invalid other_uid already took
// (returning NaN here, same as the pre-Phase-6 code did for non-numeric
// input) — no new error path, no new message:
//   1. isPgInt() rejects out-of-int4-range values (e.g. 99999999999999999),
//      which previously parsed fine as a JS number and only failed deep
//      inside a parameterized INSERT with a raw Postgres "value out of
//      range" error (unhandled -> generic 500).
//   2. `n < 1` rejects negative/zero values. uid is a SERIAL (1-based), so
//      these never correspond to a real user; previously a negative value
//      passed the old `!other` check (a nonzero negative number is truthy)
//      and reached `INSERT INTO connections (u1,u2) VALUES ($1,$2)`, where
//      it violated the `u2 REFERENCES users(uid)` foreign key — again an
//      unhandled Postgres error, not the 400 this is supposed to be.
//      VERIFIED live: other_uid: -5 returned 500 before this fix.
export function parseOtherUid(body) {
  const n = parseInt(body?.other_uid, 10);
  return isPgInt(n) && n >= 1 ? n : NaN;
}
