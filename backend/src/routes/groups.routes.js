// Ride/group routes, mounted at "/".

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
import { writeLimiter, readLimiter } from "../middleware/rateLimiter.js";

const router = Router();

router.post("/create-trip", requireAuth, writeLimiter, createTrip);

// Public, with optional auth. optionalAuth runs first so readLimiter can key
// by uid when the caller is logged in, IP otherwise.
router.post("/search-groups", optionalAuth, readLimiter, searchGroups);

router.post("/join-group", requireAuth, writeLimiter, joinGroup);
router.post("/leave-group", requireAuth, writeLimiter, leaveGroup);

router.get("/my-rides", requireAuth, readLimiter, getMyRides);

router.get("/groups/:gid", requireAuth, readLimiter, getGroupDetails);
router.delete("/groups/:gid", requireAuth, writeLimiter, deleteGroup);

export default router;
