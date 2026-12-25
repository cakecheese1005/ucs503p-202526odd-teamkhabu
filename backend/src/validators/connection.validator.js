// Parsing only; the self-connection check needs the caller's uid, so it
// lives in connection.service.js.

import { isPgInt } from "../utils/helpers.js";

// Returns NaN/invalid for bad input; the service's `!other` check turns that
// into a 400. Also rejects out-of-int4-range ids.
export function parseOtherUid(body) {
  const n = parseInt(body?.other_uid, 10);
  return isPgInt(n) && n >= 1 ? n : NaN;
}
