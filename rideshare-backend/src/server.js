// src/server.js — entry point: `npm start`
import app from "./app.js";
import { PORT } from "./config/env.js";
import { ensureRefreshTokensTable } from "./repositories/refreshToken.repository.js";

// Fire-and-forget, exactly like the old server.js: a failure only logs a warning.
ensureRefreshTokensTable().catch((e) =>
  console.warn("refresh_tokens ensure error:", e?.message)
);

app.listen(PORT, () => {
  console.log(`✅ RideShare backend listening on http://localhost:${PORT}`);
});
