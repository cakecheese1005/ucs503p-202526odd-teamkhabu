// POST /connections, GET /connections/me, GET /connections/suggested

import { Router } from "express";
import {
  createConnection,
  getConnections,
  getSuggestedConnections,
} from "../controllers/connection.controller.js";
import { requireAuth } from "../middleware/auth.js";
import { writeLimiter, readLimiter } from "../middleware/rateLimiter.js";

const router = Router();

router.post("/connections", requireAuth, writeLimiter, createConnection);
router.get("/connections/me", requireAuth, readLimiter, getConnections);
router.get("/connections/suggested", requireAuth, readLimiter, getSuggestedConnections);

export default router;
