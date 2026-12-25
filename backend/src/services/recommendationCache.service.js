// Tells the recommender to reload its cached users/connections after a
// register or new connection. Fire-and-forget: never throws, never blocks
// the request.

import { PY_SERVICE_URL, INTERNAL_SERVICE_SECRET } from "../config/env.js";

// Short on purpose: this is a background invalidation hint with nothing
// waiting on its result, not a user-facing request — no reason to hold a
// connection open as long as /predict's own 8s timeout.
const INVALIDATE_TIMEOUT_MS = 3000;

export async function invalidateRecommendationCache(reason) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), INVALIDATE_TIMEOUT_MS);

  try {
    const res = await fetch(`${PY_SERVICE_URL}/reload-model`, {
      method: "POST",
      headers: INTERNAL_SERVICE_SECRET ? { "X-Internal-Secret": INTERNAL_SERVICE_SECRET } : {},
      signal: controller.signal,
    });
    if (!res.ok) {
      console.error(`recommendation cache invalidation failed (${reason}): HTTP ${res.status}`);
    }
  } catch (err) {
    // Python service down, unreachable, or timed out. Logged only — the
    // recommendation service just keeps serving its current static cache
    // until this succeeds on a later registration/connection, or someone
    // calls /reload-model directly. Never thrown further.
    console.error(`recommendation cache invalidation failed (${reason}):`, err?.message || err);
  } finally {
    clearTimeout(timer);
  }
}
