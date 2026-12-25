// src/services/connection.service.js
//
// Business rules + response assembly for connections. No SQL here.

import * as connectionRepo from "../repositories/connection.repository.js";
import { parseOtherUid } from "../validators/connection.validator.js";
import { badRequest } from "../utils/errors.js";
import { invalidateRecommendationCache } from "./recommendationCache.service.js";

// Single combined check, same message for both causes:
// `!other` catches missing/non-numeric other_uid (NaN or 0), `other === uid`
// catches a self-connection attempt.
export async function createConnection(uid, body) {
  const other = parseOtherUid(body);
  if (!other || other === uid) throw badRequest("invalid other_uid");

  const { row, inserted } = await connectionRepo.insert(uid, other);
  const existed = !inserted;

  // Only a new edge changes the graph, so only then refresh the recommender cache.
  if (inserted) {
    invalidateRecommendationCache("connection_created").catch(() => {});
  }

  return {
    created: !existed,
    message: existed ? "connection already exists" : "connection created",
    connection: row,
  };
}

export async function getMyConnections(uid) {
  const connections = await connectionRepo.findMyConnections(uid);
  return { connections };
}

export async function getSuggestedConnections(uid) {
  const suggested = await connectionRepo.findSuggested(uid);
  return { suggested };
}
