// src/routes/auth.routes.js
//
// Legacy paths, unchanged from the monolith (mounted at "/" in app.js):
//   POST /register        POST /login        POST /token/refresh        POST /logout

import { Router } from "express";
import { register, login, refresh, logout } from "../controllers/auth.controller.js";
import { authLimiter } from "../middleware/rateLimiter.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();

router.post("/register", authLimiter, register);
router.post("/login", authLimiter, login);
router.post("/token/refresh", authLimiter, refresh);
router.post("/logout", requireAuth, logout);

export default router;
