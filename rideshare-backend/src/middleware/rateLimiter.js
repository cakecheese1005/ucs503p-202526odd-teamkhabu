// src/middleware/rateLimiter.js
import rateLimit from "express-rate-limit";

// Phase 7.7 (Section C): keys by the authenticated uid when one is present
// (requireAuth/optionalAuth both set req.user before these limiters run),
// falling back to IP for anonymous requests (search-groups, cities). Keying
// by uid rather than always by IP matters on a college campus specifically:
// many students on the same hostel/campus Wi-Fi NAT share one public IP, so
// a pure per-IP limit would let one heavy user's traffic count against
// everyone else behind the same IP, or (worse) one abusive account hiding
// behind shared IP noise. Per-uid keying ties the limit to the actual
// identity doing the requesting wherever one exists.
function keyByUserOrIp(req) {
  return req.user?.uid ? `uid:${req.user.uid}` : req.ip;
}

// Same settings as the old server.js: 30 requests / 15 min.
// ONE shared instance is applied to /register, /login and /token/refresh
// (as before), so those three routes share a single counter per client.
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: { ok: false, error: "Too many requests, please try again later." },
});

// Phase 6 (Section J): the only endpoint added since the last rate-limiting
// pass that does meaningfully expensive work per call — a full BFS, a fresh
// group/membership DB read, AND a round trip to a separate process
// (algo_service.py) on every single request, none of it cached per-request
// (Phase 5.1/5.2's caching is about data freshness, not about limiting call
// volume). Not auth-sensitive like login/register (no credential-guessing
// risk), so a higher, looser ceiling than authLimiter is appropriate —
// this protects against accidental or deliberate hammering, not brute
// force. No other route added or touched in Phase 6 does comparable
// per-request work, so no other new limiter was added (the brief:
// "do NOT apply an unnecessarily aggressive global rate limit").
export const recommendationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  message: { ok: false, error: "Too many requests, please try again later." },
});

// Phase 7.7 (Section C): the audit (Phase 7.6) found these state-changing,
// authenticated routes had NO rate limiter at all: create-trip, join-group,
// leave-group, delete-group, create-connection. Each does real write work
// (one of them — join/leave — inside a locked DB transaction), so a script
// hammering any of these could still meaningfully load the DB even though
// none of them carries login/credential-guessing risk the way auth routes
// do. 120 requests / 15 min per user is generous for a human clicking
// through the UI (even an impatient one retrying a failed join a few
// times) while still capping a scripted loop. Kept deliberately separate
// from recommendationLimiter/authLimiter rather than reusing either one,
// since conflating "write actions" with "login attempts" or "recommendation
// requests" would mean an unrelated burst on one route eats into another's
// budget for no reason.
export const writeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  keyGenerator: keyByUserOrIp,
  message: { ok: false, error: "Too many requests, please try again later." },
});

// Phase 7.7 (Section C): read-only routes that still do real DB work and
// had no limiter: search-groups (public), my-rides, group details,
// connections list/suggested, and the two public cities endpoints. These
// are hit repeatedly and automatically by normal use — Streamlit re-runs
// its whole page script on most interactions, so a single user clicking
// around can easily fire several of these in quick succession — so the
// ceiling here is deliberately much higher than writeLimiter's, purely to
// catch scripted abuse/scraping rather than to shape normal traffic.
export const readLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  keyGenerator: keyByUserOrIp,
  message: { ok: false, error: "Too many requests, please try again later." },
});
