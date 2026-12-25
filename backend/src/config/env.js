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

// Optional: the API still starts if the recommender is down; only
// POST /recommendations fails.
export const PY_SERVICE_URL =
  process.env.PY_SERVICE_URL || "http://localhost:5000";

// Shared secret sent as X-Internal-Secret on Node -> recommender calls, so
// /predict and /reload-model can't be called directly by outside clients.
// Required in production, optional in development.
export const INTERNAL_SERVICE_SECRET = process.env.INTERNAL_SERVICE_SECRET || null;


// ---------- Validate Required Environment Variables ----------

const required = [
  "DATABASE_URL",
  "JWT_SECRET",
];

// Required only when NODE_ENV=production.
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