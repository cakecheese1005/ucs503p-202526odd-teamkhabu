// src/services/recommendationCache.service.js
//
// Phase 5.2: a tiny, fire-and-forget bridge between Node and the Python
// recommendation service's STATIC cache (users + connections — see
// algo_service.py's load_static_data()/load_dynamic_data() split from
// Phase 5.1; group/membership data was already always-fresh and needs no
// invalidation here). Called from auth.service.js (after a successful
// registration) and connection.service.js (after a successful NEW
// connection is created), so the Python service doesn't keep serving
// stale users/connections indefinitely — without making either of those
// user-facing operations depend on the Python service being reachable.
//
// Node and Python are separate processes with separate memory; nothing
// here pretends otherwise — this calls the Python service's existing
// POST /reload-model over HTTP, the same mechanism already used for
// manual cache refresh. No new Python endpoint was added.
//
// Contract: invalidateRecommendationCache() NEVER throws and NEVER
// rejects. Any failure (network error, timeout, non-2xx response) is
// caught and logged server-side only. It must never affect the caller's
// own success/failure, and must never leak Python internals to an HTTP
// client — callers don't need to (and don't) check its result.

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
      // Phase 6 (Section L): same internal-secret header as /predict — see
      // config/env.js and recommendation.service.js. /reload-model is
      // explicitly called out in the brief as something that "should not be
      // casually exposed to arbitrary external users"; this is the same
      // fix applied to both Python endpoints Node calls.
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
