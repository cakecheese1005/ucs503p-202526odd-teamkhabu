// src/routes/recommendation.routes.js
//
// NEW endpoint — legacy server.js never implemented a recommendation route
// (confirmed by inspection: zero matches for "recommend"/"algo" anywhere in
// server.js), so there is no existing path or response contract to
// preserve here. POST is used because the request carries a body of
// scoring parameters (desired_departure, top_n, max_degree,
// time_window_mins), the same convention already used by
// /search-groups and /join-group elsewhere in this codebase.
// requireAuth, same as every other authenticated route — a recommendation
// is always "for the current user".

import { Router } from "express";
import { getRecommendations } from "../controllers/recommendation.controller.js";
import { requireAuth } from "../middleware/auth.js";
import { recommendationLimiter } from "../middleware/rateLimiter.js";

const router = Router();

// Phase 6 (Section J): recommendationLimiter added — see rateLimiter.js for
// why this route specifically.
router.post("/recommendations", requireAuth, recommendationLimiter, getRecommendations);

export default router;
