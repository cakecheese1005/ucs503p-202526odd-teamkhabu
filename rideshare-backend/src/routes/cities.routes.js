// src/routes/cities.routes.js
//
// Legacy paths, unchanged: both PUBLIC, no auth middleware at all (not even
// optionalAuth — the old app.get("/cities", ...) / app.get("/cities/search",
// ...) never touch req.user). Mounted at "/" in app.js, same flat pattern as
// auth.routes.js and groups.routes.js.

import { Router } from "express";
import { getCities, searchCities } from "../controllers/city.controller.js";
// Phase 7.7 (Section C): see rateLimiter.js. Both routes are fully public
// (no auth at all), so readLimiter keys by IP here.
import { readLimiter } from "../middleware/rateLimiter.js";

const router = Router();

router.get("/cities", readLimiter, getCities);
router.get("/cities/search", readLimiter, searchCities);

export default router;
