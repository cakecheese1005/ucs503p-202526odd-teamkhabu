// src/repositories/connection.repository.js
// SQL for the `connections` table only. No HTTP, no business rules.
//
// All three legacy connection routes used a single pool.query() each — no
// multi-statement transaction anywhere in this feature (unlike groups/rides).
// Preserved as-is: no BEGIN/COMMIT introduced here.

import pool from "../config/db.js";

// Undirected edge, insert order is always (requesterUid, otherUid) — the
// DB's own unique index on (LEAST(u1,u2), GREATEST(u1,u2)) is what makes
// this idempotent regardless of which user initiates. ON CONFLICT DO NOTHING
// with no target list catches any unique-violation on the table, which in
// practice means exactly this functional index.
export async function insert(requesterUid, otherUid) {
  const { rows, rowCount } = await pool.query(
    `INSERT INTO connections (u1, u2)
     VALUES ($1,$2)
     ON CONFLICT DO NOTHING
     RETURNING id, u1, u2, created_at`,
    [requesterUid, otherUid]
  );
  return { row: rows[0] ?? null, inserted: rowCount > 0 };
}

export async function findMyConnections(uid) {
  const { rows } = await pool.query(
    `SELECT u.uid, u.name, u.gender, u.year
     FROM connections c
     JOIN users u ON u.uid = (CASE WHEN c.u1=$1 THEN c.u2 ELSE c.u1 END)
     WHERE c.u1=$1 OR c.u2=$1
     ORDER BY u.name ASC`,
    [uid]
  );
  return rows;
}

// Exactly 2 hops: direct neighbors, then neighbors-of-neighbors, excluding
// self and anyone already a direct neighbor. This is NOT a recursive/
// unbounded BFS — preserved exactly as the legacy two-CTE, fixed-depth join.
export async function findSuggested(uid) {
  const { rows } = await pool.query(
    `WITH neighbors AS (
       SELECT CASE WHEN c.u1=$1 THEN c.u2 ELSE c.u1 END AS uid
       FROM connections c WHERE c.u1=$1 OR c.u2=$1
     ),
     fof AS (
       SELECT DISTINCT CASE WHEN c.u1=n.uid THEN c.u2 ELSE c.u1 END AS uid
       FROM connections c JOIN neighbors n ON c.u1=n.uid OR c.u2=n.uid
     )
     SELECT u.uid, u.name, u.year
     FROM fof JOIN users u ON u.uid=fof.uid
     WHERE u.uid<>$1
       AND u.uid NOT IN (SELECT uid FROM neighbors)
     LIMIT 20`,
    [uid]
  );
  return rows;
}

// Wraps the existing user_connection_degree(a,b) SQL function (unbounded
// shortest-path BFS via recursive CTE, defined in schema.sql). NOT called by
// any legacy route — confirmed by inspection, there is no
// `user_connection_degree` reference anywhere in server.js. Exposed here so
// a future phase (e.g. recommendation integration) can use it through the
// repository layer without inventing a new endpoint in Phase 3. Returns
// null when b is unreachable from a (verified empirically).
export async function getConnectionDegree(a, b) {
  const { rows } = await pool.query(`SELECT user_connection_degree($1,$2) AS degree`, [a, b]);
  return rows[0]?.degree ?? null;
}
