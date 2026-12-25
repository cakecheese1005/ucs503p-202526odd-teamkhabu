// src/repositories/connection.repository.js
// SQL for the `connections` table only. No HTTP, no business rules.
// Each operation is a single statement, so no transactions are needed here.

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
// unbounded BFS, just a two-CTE fixed-depth join.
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

// Connection degree between two users via the user_connection_degree() SQL
// function (recursive-CTE BFS, see db/schema.sql).
export async function getConnectionDegree(a, b) {
  const { rows } = await pool.query(`SELECT user_connection_degree($1,$2) AS degree`, [a, b]);
  return rows[0]?.degree ?? null;
}
