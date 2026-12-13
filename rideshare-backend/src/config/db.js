// src/config/database.js

import pg from "pg";
import { DATABASE_URL } from "./env.js";

const { Pool } = pg;

// Phase 7.7 (Section 3B): previously this appended `sslmode=require` onto
// DATABASE_URL whenever it had no sslmode param, on the assumption that
// the connection string's sslmode was inert alongside the explicit `ssl`
// object below. Verified empirically that it is NOT inert: pg's own
// connection-string parser recognizes "sslmode=require" and layers its own
// certificate-verification behavior on top of (not simply overridden by)
// the explicit ssl object, which this project's self-signed Postgres
// certificate then fails ("self-signed certificate" connection error).
// "sslmode=no-verify" (used in earlier phases) "worked" only because it is
// not a libpq-recognized token, so pg's parser silently ignored it and the
// explicit ssl object below did 100% of the real work the whole time.
// psycopg2 (the Python service, see algo_service.py) has no such
// tolerance and rejects "no-verify" outright as an invalid sslmode.
//
// Fix: strip any sslmode param from the connection string before handing
// it to pg, so Node's TLS behavior is governed ONLY by the explicit ssl
// object below, deterministically, regardless of what sslmode value (or
// none) the shared DATABASE_URL carries. This lets the single shared
// DATABASE_URL use the standard, psycopg2-valid `sslmode=require` for
// Python's sake without changing Node's behavior at all — confirmed via a
// direct pool.query probe that "no sslmode param" and "sslmode=no-verify"
// produce identical, successful connections against this database, while
// leaving "sslmode=require" in the string (unstripped) does not.
function stripSslMode(urlStr) {
  try {
    const u = new URL(urlStr);
    u.searchParams.delete("sslmode");
    return u.toString();
  } catch {
    // Defensive fallback: an unparseable DATABASE_URL shouldn't crash
    // startup over this cosmetic normalization — use it as-is.
    return urlStr;
  }
}

const connectionString = stripSslMode(DATABASE_URL);

// Local Postgres installs (e.g. a plain Windows install) commonly have
// SSL disabled on the server side entirely -- forcing ssl:{require:true}
// against one fails with "The server does not support SSL connections".
// Only skip SSL for localhost; a real/hosted DB still gets it.
const dbHost = new URL(connectionString).hostname;
const isLocalHost = ["localhost", "127.0.0.1", "::1"].includes(dbHost);

const pool = new Pool({
  connectionString,
  ssl: isLocalHost ? false : { require: true, rejectUnauthorized: false },
});

pool.on("connect", () => {
  console.log("✅ PostgreSQL Connected");
});

pool.on("error", (err) => {
  console.error("Database Pool Error:", err);
});

export default pool;