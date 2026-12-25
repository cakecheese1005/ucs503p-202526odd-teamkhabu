// src/config/jwt.js

import jwt from "jsonwebtoken";
import crypto from "node:crypto";

import {
  JWT_SECRET,
  ACCESS_TOKEN_EXPIRES,
  REFRESH_TOKEN_EXPIRES,
} from "./env.js";

// Access and refresh tokens carry a `type` claim and are verified against it,
// so a refresh token can't be used as an access token (and vice versa).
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