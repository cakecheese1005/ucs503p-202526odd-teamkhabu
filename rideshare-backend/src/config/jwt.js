// src/config/jwt.js

import jwt from "jsonwebtoken";
import crypto from "node:crypto";

import {
  JWT_SECRET,
  ACCESS_TOKEN_EXPIRES,
  REFRESH_TOKEN_EXPIRES,
} from "./env.js";

// Phase 6 (Section B): access and refresh tokens were previously signed
// with the exact same secret and NO distinguishing claim — a refresh token
// (payload {uid}) satisfied requireAuth's only check (`payload.uid` exists)
// just as well as a real access token, because jwt.verify() has no concept
// of "token purpose". Verified directly against the pre-Phase-6 code and
// confirmed live (a refresh token sent as a Bearer access token was
// accepted). Fixed with a minimal `type` claim embedded in the signed
// payload — not a second secret, not asymmetric keys, not a new library.
// Phase 7.7 (Section 4): discovered while writing the committed test
// suite's refresh-rotation test, which (unlike any prior manual/human-
// paced testing) issues and rotates a token fast enough to reliably hit
// this: jwt.sign() with HS256 is a pure function of its header+payload+
// secret, and `iat` (set from the signing call's current time) only has
// SECOND resolution. Two tokens signed for the same uid within the same
// wall-clock second, with no other varying claim, produce the exact same
// iat/exp and therefore the exact same signature -- a byte-for-byte
// identical JWT string. Reproduced directly: register a user, then
// immediately call /token/refresh -- the "rotated" refresh token returned
// was IDENTICAL to the one just submitted (confirmed via strict string
// equality), because both were minted in the same second. Consequence:
// refreshAccessToken()'s delete-then-insert rotation (see
// auth.service.js) deletes the row for the old token and inserts a new
// one for the "new" token, but since both values are the same string,
// the net effect is a no-op -- the single-use guarantee is silently
// defeated for that one coinciding second. This predates Phase 7.7 (the
// rotation code itself, and this token-generation code, are both
// untouched since Phase 6) and was never caught before because nothing
// previously drove refresh calls fast enough after issuance to trigger
// it reliably.
//
// Fix: a `jti` (JWT ID -- RFC 7519's standard claim for exactly this
// purpose) makes every signed token unique regardless of timing
// resolution, closing the collision at its source rather than working
// around it with a higher-resolution clock. Purely additive: nothing in
// this codebase reads or validates `jti`, so no existing behavior or API
// contract changes for any caller that doesn't look for it.
export function generateAccessToken(payload) {
  return jwt.sign(
    { ...payload, type: "access", jti: crypto.randomUUID() },
    JWT_SECRET,
    {
      expiresIn: ACCESS_TOKEN_EXPIRES,
    }
  );
}

export function generateRefreshToken(payload) {
  return jwt.sign(
    { ...payload, type: "refresh", jti: crypto.randomUUID() },
    JWT_SECRET,
    {
      expiresIn: REFRESH_TOKEN_EXPIRES,
    }
  );
}

// `expectedType`: "access" | "refresh". Verifies the signature/expiry as
// before, AND that the token was issued for the purpose the caller expects.
// A refresh token presented where an access token is expected (or vice
// versa) now fails here, not downstream. Callers that genuinely don't care
// about type (none exist in this codebase) can omit expectedType.
export function verifyToken(token, expectedType) {
  const payload = jwt.verify(token, JWT_SECRET);
  if (expectedType && payload.type !== expectedType) {
    throw new Error(`expected a ${expectedType} token`);
  }
  return payload;
}