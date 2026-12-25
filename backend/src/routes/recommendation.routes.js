// POST /recommendations (POST because the body carries scoring parameters).

import { Router } from "express";
import { getRecommendations } from "../controllers/recommendation.controller.js";
import { requireAuth } from "../middleware/auth.js";
import { recommendationLimiter } from "../middleware/rateLimiter.js";

const router = Router();

router.post("/recommendations", requireAuth, recommendationLimiter, getRecommendations);

export default router;
