// src/repositories/group.repository.js
// SQL for `groups` / `group_members`, plus the mutuals BFS (reads `connections`
// but only to assemble a group's view — the Connections *feature* itself is
// still untouched/unmounted, per Phase 2 scope).
//
// Functions taking `client` as their first argument are transaction-bound and
// MUST be called between BEGIN/COMMIT on that same client (see group.service.js).
// Functions taking no client use the shared pool for plain reads.

import pool from "../config/db.js";

// ---------- writes (transaction-bound) ----------

export async function insertGroupTx(client, { start, dest, stops, departure, capacity, preference, createdBy }) {
  const { rows } = await client.query(
    `INSERT INTO groups (start, dest, stops, departure_date, capacity, preference, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [start, dest, stops, departure, capacity, preference, createdBy]
  );
  return rows[0];
}

export async function insertMemberTx(client, gid, uid) {
  await client.query(
    `INSERT INTO group_members (gid, uid) VALUES ($1,$2) ON CONFLICT DO NOTHING`,
    [gid, uid]
  );
}

export async function deleteMemberTx(client, gid, uid) {
  await client.query(`DELETE FROM group_members WHERE gid=$1 AND uid=$2`, [gid, uid]);
}

// Order matters: group_members has no ON DELETE CASCADE on its gid FK
// (see schema.sql), so members must be deleted before the group row or the
// FK constraint rejects the second statement. Same order as the old code.
export async function deleteGroupCascadeTx(client, gid) {
  await client.query(`DELETE FROM group_members WHERE gid=$1`, [gid]);
  await client.query(`DELETE FROM groups WHERE gid=$1`, [gid]);
}

// Locks the group row for the duration of the caller's transaction.
// Selects the columns needed by any of join/leave/delete (capacity and
// preference are unused by leave/delete, but selecting them is harmless and
// avoids three near-identical queries).
export async function lockByIdTx(client, gid) {
  const { rows } = await client.query(
    `SELECT gid, capacity, preference, created_by FROM groups WHERE gid=$1 FOR UPDATE`,
    [gid]
  );
  return rows[0] ?? null;
}

export async function countMembersTx(client, gid) {
  const { rows } = await client.query(
    `SELECT COUNT(*)::int AS cnt FROM group_members WHERE gid = $1`,
    [gid]
  );
  return rows[0]?.cnt ?? 0;
}

export async function isMemberTx(client, gid, uid) {
  const { rows } = await client.query(
    `SELECT 1 FROM group_members WHERE gid=$1 AND uid=$2 LIMIT 1`,
    [gid, uid]
  );
  return rows.length > 0;
}

// ---------- reads (plain pool, no lock needed) ----------

export async function findById(gid) {
  const { rows } = await pool.query(`SELECT * FROM groups WHERE gid = $1 LIMIT 1`, [gid]);
  return rows[0] ?? null;
}

export async function findByCreator(uid) {
  const { rows } = await pool.query(
    `SELECT * FROM groups WHERE created_by=$1 ORDER BY departure_date NULLS LAST, gid DESC`,
    [uid]
  );
  return rows;
}

export async function findJoinedGidsByUser(uid) {
  const { rows } = await pool.query(
    `SELECT gid FROM group_members WHERE uid=$1 ORDER BY gid DESC`,
    [uid]
  );
  return rows.map((r) => r.gid);
}

export async function findManyByIds(gids) {
  if (!gids.length) return [];
  const { rows } = await pool.query(
    `SELECT * FROM groups WHERE gid = ANY($1::int[]) ORDER BY departure_date NULLS LAST, gid DESC`,
    [gids]
  );
  return rows;
}

// Mechanical SQL construction only; the decision of *which* filters are
// well-formed (pref enum, numeric max_size) is the service's job.
export async function searchCandidates({ preference, minCapacity }) {
  const where = [];
  const params = [];
  if (preference) {
    where.push(`preference = $${params.length + 1}`);
    params.push(preference);
  }
  if (minCapacity != null) {
    where.push(`capacity >= $${params.length + 1}`);
    params.push(minCapacity);
  }
  let sql = `SELECT * FROM groups`;
  if (where.length) sql += ` WHERE ` + where.join(" AND ");
  sql += ` ORDER BY departure_date NULLS LAST, gid DESC LIMIT 500`;
  const { rows } = await pool.query(sql, params);
  return rows;
}

// Same regex as the legacy posSql: '\|' is an ESCAPED LITERAL PIPE in
// Postgres's regex dialect (verified empirically: regexp_split_to_array
// ('A|B|C', '\|') -> {A,B,C}), not a malformed pattern. Kept byte-for-byte.
const POS_SQL = `
SELECT 
  array_position( 
    ARRAY[g.start] 
    || (CASE WHEN g.stops IS NULL OR g.stops='' THEN ARRAY[]::text[] ELSE regexp_split_to_array(g.stops, '\\|') END)
    || ARRAY[g.dest], $2
  ) AS pos_start,
  array_position( 
    ARRAY[g.start] 
    || (CASE WHEN g.stops IS NULL OR g.stops='' THEN ARRAY[]::text[] ELSE regexp_split_to_array(g.stops, '\\|') END)
    || ARRAY[g.dest], $3
  ) AS pos_dest
FROM groups g
WHERE g.gid = $1
`;

export async function getRoutePositions(gid, startTerm, destTerm) {
  const { rows } = await pool.query(POS_SQL, [gid, startTerm || "", destTerm || ""]);
  return rows[0] || { pos_start: null, pos_dest: null };
}

export async function findMembersWithYear(gid) {
  const { rows } = await pool.query(
    `SELECT gm.uid, u.name, u.gender, u.year
     FROM group_members gm
     LEFT JOIN users u ON u.uid = gm.uid
     WHERE gm.gid = $1
     ORDER BY gm.uid`,
    [gid]
  );
  return rows;
}

// LinkedIn-style shortest-degree BFS over the undirected `connections` graph,
// restricted to the given target uids. Used only to assemble a group's
// member list for display (formatGroupByRow's job) — not a Connections
// feature endpoint.
export async function findConnectionDegrees(viewerUid, targetUids) {
  if (!viewerUid || !targetUids.length) return [];
  const q = `
    WITH RECURSIVE bfs(uid, depth, path) AS (
      SELECT $1::int AS uid, 0 AS depth, ARRAY[$1::int] AS path
      UNION ALL
      SELECT
        CASE WHEN c.u1 = b.uid THEN c.u2 ELSE c.u1 END AS uid,
        b.depth + 1,
        b.path || CASE WHEN c.u1 = b.uid THEN c.u2 ELSE c.u1 END
      FROM bfs b
      JOIN connections c
        ON c.u1 = b.uid OR c.u2 = b.uid
      WHERE NOT (CASE WHEN c.u1 = b.uid THEN c.u2 ELSE c.u1 END = ANY(b.path))
    )
    SELECT u.uid, u.name, MIN(b.depth) AS degree
    FROM bfs b
    JOIN users u ON u.uid = b.uid
    WHERE b.depth > 0
      AND b.uid = ANY($2::int[])
    GROUP BY u.uid, u.name
    ORDER BY degree ASC, u.name ASC;
  `;
  const { rows } = await pool.query(q, [viewerUid, targetUids]);
  return rows;
}
