// src/middleware/auth.js
import { verifyToken } from "../config/jwt.js";
import { unauthorized } from "../utils/errors.js";

// Expect:  Authorization: Bearer <token>   with payload { uid, ... }
// (Behaviour kept from the old server.js: the scheme word is NOT checked,
//  we simply take whatever follows the first space.)
export function requireAuth(req, _res, next) {
  const header = req.headers.authorization || "";
  const [, token] = header.split(" ");
  if (!token) return next(unauthorized("auth required"));

  let payload;
  try {
    // Phase 6: require type:"access" specifically — see config/jwt.js.
    // A refresh token (type:"refresh") now fails here instead of being
    // silently accepted as a valid access token.
    payload = verifyToken(token, "access");
  } catch {
    return next(unauthorized("unauthorized"));
  }
  if (!payload?.uid) return next(unauthorized("invalid token"));

  req.user = { uid: payload.uid };
  next();
}

// Equivalent to the old readUser() helper: never blocks the request. If a
// valid Bearer token is present, req.user is set; otherwise req.user stays
// undefined and the request proceeds as anonymous. Used by /search-groups,
// which is public in the legacy backend.
export function optionalAuth(req, _res, next) {
  const header = req.headers.authorization || "";
  const [, token] = header.split(" ");
  if (!token) return next();

  try {
    const payload = verifyToken(token, "access");
    if (payload?.uid) req.user = { uid: payload.uid };
  } catch {
    // ignore - anonymous
  }
  next();
}
