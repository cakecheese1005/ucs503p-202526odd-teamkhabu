// src/services/recommendation.service.js
//
// Orchestrates a recommendation request: resolve the authenticated user's
// roll_no (the Python algorithm identifies users by roll_no, not uid),
// call the Python recommendation service's /predict, and pass its result
// back unchanged. No scoring/filtering logic lives here — that all stays
// in algo.py, untouched, exactly as instructed ("do not move the Python
// algorithm into JavaScript").

import { findRollNoByUid } from "../repositories/user.repository.js";
import { parseRecommendationParams } from "../validators/recommendation.validator.js";
import { AppError, badRequest } from "../utils/errors.js";
import { PY_SERVICE_URL, INTERNAL_SERVICE_SECRET } from "../config/env.js";

const PREDICT_TIMEOUT_MS = 8000;

export async function getRecommendations(uid, body) {
  const rollNo = await findRollNoByUid(uid);
  if (!rollNo) throw badRequest("user not found");

  const { desiredDeparture, topN, maxDegree, timeWindowMins, start, dest, stops } =
    parseRecommendationParams(body);

  const payload = {
    seeker_roll: rollNo,
    desired_departure: desiredDeparture,
    top_n: topN,
    max_degree: maxDegree,
    time_window_mins: timeWindowMins,
    seeker_start: start,
    seeker_dest: dest,
    seeker_stops: stops,
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PREDICT_TIMEOUT_MS);

  let res;
  try {
    res = await fetch(`${PY_SERVICE_URL}/predict`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        // Phase 6 (Section L): see config/env.js. Omitted entirely when
        // unset, matching algo_service.py's "no secret configured -> open"
        // fallback — never sends an empty/placeholder header.
        ...(INTERNAL_SERVICE_SECRET ? { "X-Internal-Secret": INTERNAL_SERVICE_SECRET } : {}),
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (err) {
    // Network error, connection refused, or our own timeout abort — the
    // Python service is unreachable. Distinguish this from a bug in our
    // own code with a 503, not a generic 500.
    throw new AppError(503, "recommendation service unavailable");
  } finally {
    clearTimeout(timer);
  }

  let data;
  try {
    data = await res.json();
  } catch {
    // Service responded but the body wasn't valid JSON.
    throw new AppError(502, "recommendation service returned a malformed response");
  }

  if (!res.ok || data?.ok === false) {
    throw new AppError(502, data?.error || "recommendation service error");
  }

  if (!Array.isArray(data?.recommendations)) {
    throw new AppError(502, "recommendation service returned an unexpected response shape");
  }

  return { recommendations: data.recommendations };
}
