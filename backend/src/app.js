// src/app.js
// Builds the Express app (no listening here, so it can be tested without a port).

import express from "express";
import cors from "cors";
import helmet from "helmet";

import authRoutes from "./routes/auth.routes.js";
import groupRoutes from "./routes/groups.routes.js";
import cityRoutes from "./routes/cities.routes.js";
import connectionRoutes from "./routes/connections.routes.js";
import recommendationRoutes from "./routes/recommendation.routes.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { ok } from "./utils/response.js";
import { CORS_ORIGIN } from "./config/env.js";

const app = express();

// Security headers (X-Content-Type-Options, X-Frame-Options, etc.).
app.use(helmet());

// CORS_ORIGIN is "*" in dev; set a comma-separated allowlist in production.
const corsOrigin =
  CORS_ORIGIN === "*" ? "*" : CORS_ORIGIN.split(",").map((o) => o.trim());
app.use(cors({ origin: corsOrigin }));

app.use(express.json({ limit: "1mb" }));

// Health check
app.get("/", (_req, res) => ok(res, { message: "RideShare backend OK" }));

app.use(authRoutes);
app.use(groupRoutes);
app.use(cityRoutes);
app.use(connectionRoutes);
app.use(recommendationRoutes);

// Must be registered last
app.use(errorHandler);

export default app;
