// src/config/env.js

import dotenv from "dotenv";

dotenv.config();

export const PORT = Number(process.env.PORT) || 3000;

export const JWT_SECRET = process.env.JWT_SECRET;

export const ACCESS_TOKEN_EXPIRES =
  process.env.ACCESS_TOKEN_EXPIRES || "15m";

export const REFRESH_TOKEN_EXPIRES =
  process.env.REFRESH_TOKEN_EXPIRES || "30d";

export const DATABASE_URL = process.env.DATABASE_URL;

export const DEV_ALLOW_UNKNOWN_CITIES =
  process.env.DEV_ALLOW_UNKNOWN_CITIES === "true";

export const NODE_ENV =
  process.env.NODE_ENV || "development";

export const BCRYPT_ROUNDS =
  Number(process.env.BCRYPT_ROUNDS) || 10;

export const CORS_ORIGIN =
  process.env.CORS_ORIGIN || "*";

// Added in Phase 5. Base URL of the Python recommendation service
// (algo_service.py's Flask app). Deliberately NOT added to the `required`
// list below: the fail-fast behavior for JWT_SECRET/DATABASE_URL was an
// explicit, approved Phase 1 decision for credentials the app cannot run
// safely without. The recommendation service is a separate, optional
// dependency — if it's down, /recommendations should fail with a clear
// 503 at request time (see recommendation.service.js), not crash the whole
// Node process at startup.
export const PY_SERVICE_URL =
  process.env.PY_SERVICE_URL || "http://localhost:5000";

// Phase 6 (Section L): shared secret for Node -> Python service-to-service
// calls (/predict, /reload-model). Verified that neither endpoint checked
// any form of caller identity before this — /predict accepts an arbitrary
// seeker_roll in its JSON body and returns that person's full recommendation
// list (including named mutual connections), with nothing tying the request
// to the Node backend specifically. If the Python service's port is
// reachable by anyone other than this Node process (e.g. no network-level
// firewall in front of it), that is a real information-disclosure path
// around Node's own auth. A full OAuth/mTLS setup would be disproportionate
// for one internal service-to-service hop, so this uses the brief's own
// suggested pattern instead: a shared secret sent as a header, checked by
// Python.
//
// Phase 6.1 (Section A): Phase 6 left this unset-able everywhere, including
// production — reviewed and flagged as not acceptable for a "hardened"
// config, since an operator who simply forgot to set it would silently end
// up with an unauthenticated Python service. Fixed below: in production
// this is now in the required/fail-fast list (same treatment as
// DATABASE_URL/JWT_SECRET); in development it stays optional, exactly as
// Phase 6 left it, with a startup warning (see algo_service.py for the
// equivalent Python-side check — both processes enforce this independently
// so a half-configured deployment can't leave Node silently calling Python
// without the header while Python correctly requires one, which would
// break Node -> Python communication with 403s instead of catching the
// misconfiguration at startup).
export const INTERNAL_SERVICE_SECRET = process.env.INTERNAL_SERVICE_SECRET || null;


// ---------- Validate Required Environment Variables ----------

const required = [
  "DATABASE_URL",
  "JWT_SECRET",
];

// Phase 6.1: production-only required vars. Kept separate from the
// always-required list above instead of merged into it, so development
// (the default when NODE_ENV is unset) keeps working exactly as before
// without INTERNAL_SERVICE_SECRET configured — only a production run is
// forced to configure it.
const requiredInProduction = ["INTERNAL_SERVICE_SECRET"];

for (const key of required) {
  if (!process.env[key]) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
}

if ((process.env.NODE_ENV || "development") === "production") {
  for (const key of requiredInProduction) {
    if (!process.env[key]) {
      // Never interpolate/log the value itself — only ever the key name.
      throw new Error(
        `Missing required environment variable: ${key} (required when NODE_ENV=production)`
      );
    }
  }
} else if (!process.env.INTERNAL_SERVICE_SECRET) {
  console.warn(
    "⚠️  INTERNAL_SERVICE_SECRET is not set. This is fine for local " +
    "development only — Node -> Python calls will omit the internal auth " +
    "header, and the Python service accepts that ONLY when it hasn't been " +
    "configured with a secret either. Set INTERNAL_SERVICE_SECRET (and the " +
    "matching value on the Python side) before running with NODE_ENV=production " +
    "— production startup will refuse to start without it."
  );
}