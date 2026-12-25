// src/middleware/auth.js
import { verifyToken } from "../config/jwt.js";
import { unauthorized } from "../utils/errors.js";

// Expects: Authorization: Bearer <token>
export function requireAuth(req, _res, next) {
  const header = req.headers.authorization || "";
  const [, token] = header.split(" ");
  if (!token) return next(unauthorized("auth required"));

  let payload;
  try {
    // Reject refresh tokens here; only access tokens authenticate requests.
    payload = verifyToken(token, "access");
  } catch {
    return next(unauthorized("unauthorized"));
  }
  if (!payload?.uid) return next(unauthorized("invalid token"));

  req.user = { uid: payload.uid };
  next();
}

// Never blocks the request: sets req.user if a valid Bearer token is present,
// otherwise continues as anonymous. Used by the public /search-groups.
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
