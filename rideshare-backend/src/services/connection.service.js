// src/services/connection.service.js
//
// Business rules + response assembly for connections. No SQL here.

import * as connectionRepo from "../repositories/connection.repository.js";
import { parseOtherUid } from "../validators/connection.validator.js";
import { badRequest } from "../utils/errors.js";
import { invalidateRecommendationCache } from "./recommendationCache.service.js";

// Single combined check, same message for both causes — preserved exactly:
// `!other` catches missing/non-numeric other_uid (NaN or 0), `other === uid`
// catches a self-connection attempt. Legacy never distinguishes the two with
// different error text, so this doesn't either.
export async function createConnection(uid, body) {
  const other = parseOtherUid(body);
  if (!other || other === uid) throw badRequest("invalid other_uid");

  const { row, inserted } = await connectionRepo.insert(uid, other);
  const existed = !inserted;

  // Phase 5.2: only invalidate when a NEW edge was actually created — a
  // duplicate/already-exists result (existed === true) changes nothing in
  // the graph, so there's nothing stale to refresh. Fire-and-forget, same
  // contract as in auth.service.js: never awaited, never throws.
  if (inserted) {
    invalidateRecommendationCache("connection_created").catch(() => {});
  }

  return {
    created: !existed,
    message: existed ? "connection already exists" : "connection created",
    connection: row,
  };
}

// Note (Phase 5.2 scope check): no connection-removal endpoint exists
// anywhere in this application — DELETE /connections/:id returns 404 on
// both legacy server.js and this modular app (confirmed in Phase 3's
// testing). Per the Phase 5.2 brief, no invalidation hook is added for
// that case: there is no operation to hook it to, and inventing a removal
// endpoint merely to have somewhere to put a cache-invalidation call would
// be adding a new feature, not fixing cache consistency.

export async function getMyConnections(uid) {
  const connections = await connectionRepo.findMyConnections(uid);
  return { connections };
}

export async function getSuggestedConnections(uid) {
  const suggested = await connectionRepo.findSuggested(uid);
  return { suggested };
}
