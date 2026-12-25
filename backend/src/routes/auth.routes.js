// POST /register, /login, /token/refresh, /logout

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
