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

// Phase 6 (Section I): helmet was already a dependency (package.json) but
// was never actually imported/mounted anywhere in this app — verified by a
// repo-wide grep for "helmet" that returned zero matches outside
// package.json/package-lock.json before this change. No security headers
// (X-Content-Type-Options, X-Frame-Options, etc.) were being sent. Enabled
// with its own defaults — this is a pure JSON API (no HTML views, no
// inline scripts to whitelist), so helmet's default Content-Security-Policy
// and other defaults need no customization here.
app.use(helmet());

// Phase 6 (Section H): CORS_ORIGIN has existed in config/env.js since
// before Phase 6 but was never passed to cors() — verified: app.use(cors())
// took no arguments, so the `cors` package's own default (reflects/allows
// any origin, credentials disabled) applied regardless of CORS_ORIGIN's
// value. This app authenticates with a Bearer header, not cookies, so
// credentials-mode CORS was never in play — the brief's specific warning
// ("Access-Control-Allow-Origin: * if credentials are enabled") did not
// apply as a live vulnerability. CORS_ORIGIN is now actually wired in so
// operators who DO want to lock this down for production (comma-separated
// explicit origins) can, while "*" (the existing default, unchanged) keeps
// today's practical local-dev/Streamlit-frontend behavior working exactly
// as before.
const corsOrigin =
  CORS_ORIGIN === "*" ? "*" : CORS_ORIGIN.split(",").map((o) => o.trim());
app.use(cors({ origin: corsOrigin }));

app.use(express.json({ limit: "1mb" }));

// Health check (same as the old GET /)
app.get("/", (_req, res) => ok(res, { message: "RideShare backend OK" }));

// Phase 1: auth. Phase 2: groups/rides. Phase 4: cities. Phase 3: connections.
// Phase 5: recommendation (new endpoint, calls the Python service).
app.use(authRoutes);
app.use(groupRoutes);
app.use(cityRoutes);
app.use(connectionRoutes);
app.use(recommendationRoutes);

// Must be registered last
app.use(errorHandler);

export default app;
