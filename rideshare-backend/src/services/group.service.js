// src/services/group.service.js
//
// Business rules, authorization decisions, transaction orchestration, and
// response assembly for groups/rides. No SQL here — everything goes through
// group.repository.js / user.repository.js.

import pool from "../config/db.js";
import * as groupRepo from "../repositories/group.repository.js";
import * as userRepo from "../repositories/user.repository.js";
import {
  isValidPreference,
  requireCreateTripFields,
  sanitizeStops,
  parseCreateTripOptionals,
} from "../validators/group.validator.js";
import { isValidCity } from "../utils/cityValidator.js";
import { badRequest, forbidden, notFound, AppError } from "../utils/errors.js";

// Checks a city string is exactly "Patiala" (case-insensitive) — same rule
// as the old isPatialaCity(). Kept here, not in the validator, because it's
// a platform-specific business rule (every ride must touch this campus
// city), not a generic field-shape check.
function isPatialaCity(s) {
  return typeof s === "string" && s.trim().toLowerCase() === "patiala";
}

// ---------- response assembly (the formatGroupByRow equivalent) ----------
// Same shape, same field names, same N+1 pattern as the old code: one
// members query and (when there's an authenticated viewer) one mutuals BFS
// query per group. Not optimized here — Phase 2 preserves behavior first.
async function assembleGroupView(row, viewerUid = null) {
  const members = await groupRepo.findMembersWithYear(row.gid);
  const seats_left = Math.max(0, (row.capacity || 0) - members.length);

  const route = [row.start, ...(row.stops ? row.stops.split("|") : []), row.dest].filter(Boolean);

  let mutual_friends = [];
  if (viewerUid && members.length) {
    const targetUids = members.map((m) => Number(m.uid)).filter((u) => u !== Number(viewerUid));
    if (targetUids.length) {
      const rows = await groupRepo.findConnectionDegrees(viewerUid, targetUids);
      mutual_friends = rows.map((r) => ({
        uid: r.uid,
        name: r.name,
        degree: Number(r.degree),
        degree_label: Number(r.degree) === 1 ? "1st" : Number(r.degree) === 2 ? "2nd" : "3rd+",
      }));
    }
  }

  return {
    gid: row.gid,
    start: row.start,
    dest: row.dest,
    stops: row.stops ? row.stops.split("|") : [],
    route,
    departure_date: row.departure_date,
    capacity: row.capacity,
    preference: row.preference,
    created_by: row.created_by,
    members,
    seats_left,
    mutual_friends,
    mutual_count: mutual_friends.length,
    is_member: viewerUid != null && members.some((m) => Number(m.uid) === Number(viewerUid)),
  };
}

// ---------- create trip ----------
//
// NOTE ON ORDERING: the old handler interleaves pure checks with one
// DB-dependent check (FEMALE_ONLY gender lookup) in a specific sequence, and
// the capacity-bounds check comes LAST — after that DB call — which looks
// like an accident of the original implementation rather than an
// intentional design. Phase 2 preserves it exactly rather than "fixing" the
// order, so this function runs the full legacy sequence itself instead of a
// single up-front validation pass. See Phase 2 report, section N.
export async function createTrip(body, creatorUid) {
  const raw = body || {};

  // 1-2: required fields
  const { startNorm, destNorm } = requireCreateTripFields(raw, creatorUid);

  // 3-4: city validity
  if (!isValidCity(startNorm)) throw badRequest("Invalid start city");
  if (!isValidCity(destNorm)) throw badRequest("Invalid destination city");

  // 5: stops (never throws)
  const stopsStr = sanitizeStops(raw.stops, startNorm, destNorm, isValidCity);

  // 6: Patiala rule (stops don't count)
  const startIsPatiala = isPatialaCity(startNorm);
  const destIsPatiala = isPatialaCity(destNorm);
  if (!(startIsPatiala || destIsPatiala)) {
    throw badRequest("either start or destination must be Patiala");
  }

  // 7-10: defaulting/parsing
  const { capacity, preference, departure, autoJoinCreator } = parseCreateTripOptionals(raw);

  // 11: preference enum
  if (!isValidPreference(preference)) throw badRequest("invalid preference");

  // 12: FEMALE_ONLY creator-gender gate (DB read)
  if (preference === "FEMALE_ONLY") {
    const gender = (await userRepo.findGenderByUid(creatorUid) || "").toUpperCase();
    if (gender !== "F") throw forbidden("only female users can create FEMALE_ONLY groups");
  }

  // 13: capacity bounds — intentionally last, matching the old code
  if (capacity <= 0 || capacity > 200) throw badRequest("capacity must be between 1 and 200");

  const client = await pool.connect();
  let g;
  try {
    await client.query("BEGIN");
    g = await groupRepo.insertGroupTx(client, {
      start: startNorm, dest: destNorm, stops: stopsStr, departure, capacity, preference, createdBy: creatorUid,
    });
    if (autoJoinCreator) {
      await groupRepo.insertMemberTx(client, g.gid, creatorUid);
    }
    await client.query("COMMIT");
  } catch (tErr) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("create-trip tx error:", tErr);
    // Preserves the old route's specific message for this failure, instead
    // of falling through to the generic "internal server error".
    throw new AppError(500, "could not create group");
  } finally {
    client.release();
  }

  const group = await assembleGroupView(g, creatorUid);
  return { gid: g.gid, group };
}

// ---------- group details ----------
export async function getGroupDetails(gid, viewerUid) {
  const row = await groupRepo.findById(gid);
  if (!row) throw notFound("group not found");
  return assembleGroupView(row, viewerUid);
}

// ---------- search groups (public; viewerUid may be null) ----------
export async function searchGroups(query, viewerUid) {
  const { startTerm, destTerm, desiredDeparture, scope, windowMins, pref, minCapacity } = query;

  const candidatesFilter = {};
  if (pref && isValidPreference(pref)) candidatesFilter.preference = pref;
  if (minCapacity) candidatesFilter.minCapacity = minCapacity;

  let candidates = await groupRepo.searchCandidates(candidatesFilter);

  // FemaleOnly: hidden from known male viewers only (anonymous/unknown-gender
  // viewers are NOT filtered — see Phase 2 report, bugs section).
  if (viewerUid) {
    const gender = (await userRepo.findGenderByUid(viewerUid) || "").toUpperCase();
    if (gender === "M") {
      candidates = candidates.filter((g) => String(g.preference).toUpperCase() !== "FEMALE_ONLY");
    }
  }

  const filtered = [];
  const windowMs = windowMins * 60 * 1000;

  for (const g of candidates) {
    if (startTerm || destTerm) {
      const { pos_start: posStart, pos_dest: posDest } = await groupRepo.getRoutePositions(g.gid, startTerm, destTerm);
      let okMatch = false;
      if (startTerm && destTerm) okMatch = posStart !== null && posDest !== null && posStart < posDest;
      else if (startTerm) okMatch = posStart !== null;
      else if (destTerm) okMatch = posDest !== null;
      if (!okMatch) continue;
    }

    if (desiredDeparture) {
      if (!g.departure_date) continue;
      const depMs = new Date(g.departure_date).getTime();

      if (scope === "day") {
        const d0 = new Date(desiredDeparture);
        const dayStart = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate()).getTime();
        const dayEnd = dayStart + 24 * 60 * 60 * 1000 - 1;
        if (depMs < dayStart || depMs > dayEnd) continue;
      } else {
        const want = desiredDeparture.getTime();
        if (depMs < want - windowMs || depMs > want + windowMs) continue;
      }
    }

    filtered.push(g);
  }

  return Promise.all(filtered.map((g) => assembleGroupView(g, viewerUid)));
}

// ---------- join group (CRITICAL: transaction + row lock) ----------
export async function joinGroup(gid, uid) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const g = await groupRepo.lockByIdTx(client, gid); // SELECT ... FOR UPDATE
    if (!g) {
      await client.query("ROLLBACK");
      throw notFound("group not found");
    }

    if (Number(g.created_by) === Number(uid)) {
      await client.query("ROLLBACK");
      throw badRequest("creator cannot join own group");
    }

    const pref = String(g.preference || "ALL").toUpperCase();
    if (pref === "FEMALE_ONLY") {
      const gender = (await userRepo.findGenderByUid(uid) || "").toUpperCase();
      if (gender === "M") {
        await client.query("ROLLBACK");
        throw forbidden("female-only group");
      }
    }

    const cnt = await groupRepo.countMembersTx(client, gid); // capacity check WHILE HOLDING THE LOCK
    if (cnt >= g.capacity) {
      await client.query("ROLLBACK");
      throw badRequest("group full");
    }

    if (await groupRepo.isMemberTx(client, gid, uid)) {
      await client.query("ROLLBACK");
      throw badRequest("already a member");
    }

    await groupRepo.insertMemberTx(client, gid, uid);
    await client.query("COMMIT");
  } catch (err) {
    // AppError cases above already rolled back before throwing; this catches
    // genuine unexpected failures (e.g. a dropped connection mid-transaction).
    if (!(err instanceof AppError)) {
      await client.query("ROLLBACK").catch(() => {});
      console.error("join-group error:", err);
    }
    throw err; // AppError -> its own status/message; otherwise -> generic 500
  } finally {
    client.release();
  }

  const row = await groupRepo.findById(gid);
  return { group: await assembleGroupView(row, uid) };
}

// ---------- leave group (CRITICAL: transaction + row lock) ----------
export async function leaveGroup(gid, uid) {
  const client = await pool.connect();
  let notAMember = false;
  try {
    await client.query("BEGIN");

    const g = await groupRepo.lockByIdTx(client, gid);
    if (!g) {
      await client.query("ROLLBACK");
      throw notFound("group not found");
    }
    if (Number(g.created_by) === Number(uid)) {
      await client.query("ROLLBACK");
      throw badRequest("creator must delete group");
    }

    if (!(await groupRepo.isMemberTx(client, gid, uid))) {
      // Idempotent success: nothing to roll back, but still ROLLBACK the
      // (no-op) transaction exactly as the old code does, then return 200.
      await client.query("ROLLBACK");
      notAMember = true;
    } else {
      await groupRepo.deleteMemberTx(client, gid, uid);
      await client.query("COMMIT");
    }
  } catch (err) {
    if (!(err instanceof AppError)) {
      await client.query("ROLLBACK").catch(() => {});
      console.error("leave-group error:", err);
    }
    throw err;
  } finally {
    client.release();
  }

  if (notAMember) return { left: true };

  const row = await groupRepo.findById(gid);
  if (row) return { left: true, group: await assembleGroupView(row, uid) };
  return { left: true };
}

// ---------- delete group (CRITICAL: transaction + row lock) ----------
export async function deleteGroup(gid, uid) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const g = await groupRepo.lockByIdTx(client, gid);
    if (!g) {
      await client.query("ROLLBACK");
      throw notFound("group not found");
    }
    if (Number(g.created_by) !== Number(uid)) {
      await client.query("ROLLBACK");
      throw forbidden("only creator can delete");
    }

    await groupRepo.deleteGroupCascadeTx(client, gid); // members first, then group (no ON DELETE CASCADE in schema)
    await client.query("COMMIT");
  } catch (err) {
    if (!(err instanceof AppError)) {
      await client.query("ROLLBACK").catch(() => {});
      console.error("DELETE /groups/:gid error:", err);
    }
    throw err;
  } finally {
    client.release();
  }

  return { deleted: true };
}

// ---------- my rides ----------
export async function getMyRides(uid) {
  const createdRows = await groupRepo.findByCreator(uid);
  const created = await Promise.all(createdRows.map((g) => assembleGroupView(g, uid)));

  const joinedGids = await groupRepo.findJoinedGidsByUser(uid);
  const joinedRows = await groupRepo.findManyByIds(joinedGids);
  const joined = await Promise.all(joinedRows.map((g) => assembleGroupView(g, uid)));

  const now = Date.now();
  function split(arr) {
    const out = { upcoming: [], past: [] };
    for (const g of arr) {
      const t = g.departure_date ? new Date(g.departure_date).getTime() : null;
      if (t && t >= now) out.upcoming.push(g);
      else out.past.push(g);
    }
    return out;
  }

  return { created: split(created), joined: split(joined) };
}
