// src/routes/cities.routes.js
//
// GET /cities, GET /cities/search — both public, no auth middleware.

import { Router } from "express";
import { getCities, searchCities } from "../controllers/city.controller.js";
import { readLimiter } from "../middleware/rateLimiter.js";

const router = Router();

router.get("/cities", readLimiter, getCities);
router.get("/cities/search", readLimiter, searchCities);

export default router;
