// src/validators/recommendation.validator.js
//
// POST /recommendations body (all fields optional):
//   desired_departure  date string, passed through (algo.py parses it leniently)
//   top_n              int, default 10, clamped to [1, 50]
//   max_degree         int, default 5, clamped to [1, 10] (bounds BFS depth)
//   time_window_mins   int, default 60, clamped to [1, 10080]
//   start, dest        known city names
//   stops              string | string[], only used when start and dest are
//                      both given; unknown stops are dropped (same as /create-trip)
//
// Without start/dest, recommendations skip route-similarity scoring.

import { badRequest } from "../utils/errors.js";
import { normalizeCityName } from "../utils/helpers.js";
import { sanitizeStops } from "./group.validator.js";
import { isValidCity } from "../utils/cityValidator.js";

function intOr(value, fallback) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

export function parseRecommendationParams(body) {
  const raw = body || {};

  const topN = clamp(intOr(raw.top_n, 10), 1, 50);
  const maxDegree = clamp(intOr(raw.max_degree, 5), 1, 10);
  const timeWindowMins = clamp(intOr(raw.time_window_mins, 60), 1, 10080);
  const desiredDeparture = raw.desired_departure ? String(raw.desired_departure) : null;

  let start = null;
  let dest = null;
  let stops = null;

  if (raw.start) {
    const startNorm = normalizeCityName(raw.start);
    if (!startNorm || !isValidCity(startNorm)) throw badRequest("invalid start city");
    start = startNorm;
  }
  if (raw.dest) {
    const destNorm = normalizeCityName(raw.dest);
    if (!destNorm || !isValidCity(destNorm)) throw badRequest("invalid dest city");
    dest = destNorm;
  }
  if (raw.stops && start && dest) {
    const joined = sanitizeStops(raw.stops, start, dest, isValidCity);
    stops = joined ? joined.split("|") : [];
  }

  return { desiredDeparture, topN, maxDegree, timeWindowMins, start, dest, stops };
}
