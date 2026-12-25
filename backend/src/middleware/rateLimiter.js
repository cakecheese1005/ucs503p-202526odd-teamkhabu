// src/middleware/rateLimiter.js
import rateLimit from "express-rate-limit";

// Key by user id when authenticated, else by IP. Many students share one
// campus IP, so IP-only limits would throttle everyone together.
function keyByUserOrIp(req) {
  return req.user?.uid ? `uid:${req.user.uid}` : req.ip;
}

// 30 requests / 15 min, one shared counter for /register, /login and /token/refresh.
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: { ok: false, error: "Too many requests, please try again later." },
});

// Tighter limit: each call runs a BFS, DB reads and a round trip to the recommender.
export const recommendationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  message: { ok: false, error: "Too many requests, please try again later." },
});

// State-changing routes (create/join/leave/delete trip, add connection).
export const writeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  keyGenerator: keyByUserOrIp,
  message: { ok: false, error: "Too many requests, please try again later." },
});

// Read routes that still hit the DB (search, my rides, group details,
// connections, cities). Generous, since normal UI use polls these often.
export const readLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  keyGenerator: keyByUserOrIp,
  message: { ok: false, error: "Too many requests, please try again later." },
});
