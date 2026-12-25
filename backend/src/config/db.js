// src/config/database.js

import pg from "pg";
import { DATABASE_URL } from "./env.js";

const { Pool } = pg;

// pg treats sslmode in the URL as extra cert-verification rules, which breaks
// against a self-signed DB cert. Strip it so the explicit `ssl` option below is
// the only thing controlling TLS.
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