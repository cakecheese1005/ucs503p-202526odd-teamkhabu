// src/validators/recommendation.validator.js
//
// Pure parsing/validation for the POST /recommendations request body.
// There is no legacy contract to preserve — server.js never implemented a
// recommendation route at all.
//
// Accepted request schema (Phase 5.1, Section 10):
//   desired_departure  string, optional. ISO-ish date string. Not strictly
//                      validated here — algo.py's parse_dt() already
//                      parses leniently and falls back to null on failure,
//                      so duplicating that parser here would just risk
//                      diverging from it. Passed through as-is.
//   top_n              integer, optional, default 10, clamped to [1, 50].
//   max_degree         integer, optional, default 5, clamped to [1, 10]
//                      (bounds the BFS depth cost in algo.py).
//   time_window_mins   integer, optional, default 60, clamped to
//                      [1, 10080] (one week).
//   start              string, optional. A city name. If given, must be a
//                      known city (same isValidCity list Groups/Rides
//                      uses) — reusing existing, already-validated city
//                      data rather than inventing a new one.
//   dest               string, optional. Same rules as start.
//   stops              string | string[], optional. Only processed when
//                      BOTH start and dest are present (sanitizeStops, the
//                      same helper /create-trip uses, needs both to
//                      de-dupe against). Unknown/invalid stop names are
//                      silently dropped, exactly like /create-trip does —
//                      not a new behavior invented for this endpoint.
//
// start/dest/stops are all optional — a caller that omits them still gets
// recommendations, just without the route-similarity scoring dimension
// (see route_contribution's "unspecified" tier in algo.py). This keeps
// existing/simple callers working, per the brief's explicit instruction
// not to make validation so restrictive that legitimate use cases break.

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
