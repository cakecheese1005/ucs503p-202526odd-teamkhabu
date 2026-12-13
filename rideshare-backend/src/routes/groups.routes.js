// src/routes/groups.routes.js
//
// Legacy paths, unchanged from the monolith (mounted at "/" in app.js, same
// as auth.routes.js — NOT under an "/api/groups" or "/groups" prefix, since
// the legacy paths themselves are flat and inconsistent: most routes are
// top-level ("/create-trip", "/search-groups", "/join-group", "/leave-group",
// "/my-rides") while details/delete use "/groups/:gid").
//
// /my-rides is registered before /groups/:gid as a defensive habit. In this
// specific path layout there is no actual collision risk — "/groups/:gid"
// only matches paths starting with "/groups/", and "/my-rides" doesn't — but
// the ordering costs nothing and documents the intent.

import { Router } from "express";
import {
  createTrip,
  searchGroups,
  joinGroup,
  leaveGroup,
  deleteGroup,
  getGroupDetails,
  getMyRides,
} from "../controllers/group.controller.js";
import { requireAuth, optionalAuth } from "../middleware/auth.js";
// Phase 7.7 (Section C): none of this file's routes had a rate limiter
// before — see rateLimiter.js for why writeLimiter/readLimiter exist and
// how they're keyed.
import { writeLimiter, readLimiter } from "../middleware/rateLimiter.js";

const router = Router();

router.post("/create-trip", requireAuth, writeLimiter, createTrip);

// Public endpoint with optional auth, matching the legacy app.post(
// "/search-groups", async (req,res)=>{ const viewer = readUser(req); ... })
// — no requireAuth here. optionalAuth runs first so readLimiter can key by
// uid when the caller happens to be logged in, IP otherwise.
router.post("/search-groups", optionalAuth, readLimiter, searchGroups);

router.post("/join-group", requireAuth, writeLimiter, joinGroup);
router.post("/leave-group", requireAuth, writeLimiter, leaveGroup);

router.get("/my-rides", requireAuth, readLimiter, getMyRides);

router.get("/groups/:gid", requireAuth, readLimiter, getGroupDetails);
router.delete("/groups/:gid", requireAuth, writeLimiter, deleteGroup);

export default router;
