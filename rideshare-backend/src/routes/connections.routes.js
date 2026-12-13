// src/routes/connections.routes.js
//
// CORRECTED from the original scaffold, which had WRONG paths (POST "/",
// GET "/", GET "/suggested" — meant to be mounted under an "/api/connections"
// prefix per the original target app.js). The actual legacy server.js has no
// bare GET /connections at all; it's GET /connections/me. Mounted flat at
// "/" in app.js (no prefix), same pattern as auth/groups/cities routes, with
// full literal legacy paths here.

import { Router } from "express";
import {
  createConnection,
  getConnections,
  getSuggestedConnections,
} from "../controllers/connection.controller.js";
import { requireAuth } from "../middleware/auth.js";
// Phase 7.7 (Section C): see rateLimiter.js.
import { writeLimiter, readLimiter } from "../middleware/rateLimiter.js";

const router = Router();

router.post("/connections", requireAuth, writeLimiter, createConnection);
router.get("/connections/me", requireAuth, readLimiter, getConnections);
router.get("/connections/suggested", requireAuth, readLimiter, getSuggestedConnections);

export default router;
