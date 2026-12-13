# RideShare — Campus Ride-Sharing Platform

A ride-sharing coordination platform built for a college campus, where students currently organize shared cabs through unmanaged WhatsApp groups. RideShare replaces that with a searchable, capacity-safe system for posting and joining trips, built-in connections/mutual-friend context, a female-only ride preference, and graph-based ride recommendations.

## 1. Overview and key features

- **Post and find trips**: create a ride ("start → destination", optional stops, capacity, departure time) and search for others going the same way.
- **Capacity-safe group joining**: joining a ride is a database transaction with row-level locking — a ride can never be overbooked, even under concurrent join attempts (verified by an automated concurrency test, see §10).
- **Connections graph**: users can connect with each other; mutual-connection count and BFS-based connection degree feed into both the UI and the recommendation score.
- **Female-only ride option**: a ride can be restricted to female riders only, a safety feature directly motivated by the original campus problem.
- **Recommendations**: a separate Python service scores and ranks candidate rides for a user using route similarity, departure-time closeness, available seats, and mutual-connection signals (see §12 — this is explicitly **not** a machine-learning model; it's a transparent, rule/score-based ranking).
- **JWT authentication** with short-lived access tokens and single-use, rotating refresh tokens.
- A small **Streamlit** frontend covering login/register, trip creation/search, ride details, "my rides," connections, and recommendations.

## 2. Architecture and request flow

```
┌─────────────────┐       HTTP (JSON)        ┌──────────────────────┐
│  Streamlit app   │ ───────────────────────▶ │   Node.js / Express   │
│ (streamlit_app/) │ ◀─────────────────────── │      (src/app.js)     │
└─────────────────┘                           └──────────┬───────────┘
                                                            │
                                   ┌────────────────────────┼───────────────────────┐
                                   │                        │                        │
                                   ▼                        ▼                        ▼
                         ┌───────────────────┐   ┌─────────────────────┐   ┌──────────────────┐
                         │     PostgreSQL     │   │  algo_service.py     │   │ cities/cities_   │
                         │  (schema.sql)      │   │  (Flask, port 5000)  │   │ only.csv (in-mem) │
                         └───────────────────┘   └──────────┬───────────┘   └──────────────────┘
                                                              │
                                                              ▼
                                                     PostgreSQL (read-only
                                                     queries for scoring)
```

- **Streamlit never talks to Postgres or the Python service directly.** It only calls the Node API (`streamlit_app/config.py` reads a single `NODE_API_BASE_URL` and nothing else).
- **Node (`src/`) is the only component with database credentials and business logic.** Routes → controllers (parse/validate HTTP in/out) → services (business rules, transactions) → repositories (SQL). Request flow for a typical write, e.g. joining a ride:
  `POST /join-group → groups.routes.js → group.controller.js → group.service.js (BEGIN → SELECT...FOR UPDATE → capacity check → INSERT member → COMMIT) → group.repository.js`.
- **`algo_service.py` is a separate, internal-only Flask service** Node calls over HTTP (`POST /predict`) when a user requests recommendations. It reads the same Postgres database directly (for graph/history data) but has no write path and is never reachable from Streamlit. An optional shared-secret header (`INTERNAL_SERVICE_SECRET`) authenticates Node → Python calls; see §12.
- **`server.js` at the repo root is a deprecated, pre-refactor monolith**, kept only for reference (see §4 and §12) — it is not used by the running application.

## 3. Tech stack

| Layer | Technology |
|---|---|
| Backend API | Node.js, Express 4, `pg` (node-postgres) |
| Auth | `jsonwebtoken` (JWT), `bcrypt` (password hashing) |
| Security middleware | `helmet`, `cors`, `express-rate-limit` |
| Database | PostgreSQL |
| Recommendation service | Python 3, Flask, `psycopg2-binary` |
| Frontend | Streamlit |
| Testing | Node's built-in `node:test` runner (no external test framework) |

## 4. Repository structure

```
backend-rideshare/
├── src/                        Current, maintained Node application
│   ├── app.js                  Express app wiring (middleware + routes)
│   ├── server.js               Entry point (npm start)
│   ├── config/                 env.js, db.js, jwt.js
│   ├── controllers/            HTTP <-> service glue, no SQL/business logic
│   ├── services/                Business rules, transactions
│   ├── repositories/           SQL only
│   ├── middleware/              auth.js, rateLimiter.js, errorHandler.js
│   ├── validators/              Request body/param parsing & validation
│   └── tests/                   Committed node:test suite (see §10)
├── server.js                    DEPRECATED pre-refactor monolith — reference only, not run by anything (see §12)
├── algo_service.py              Flask recommendation microservice
├── algo.py                      Pure scoring/graph logic used by algo_service.py
├── schema.sql                   PostgreSQL schema (tables + the BFS connection-degree function)
├── cleanup_legacy_refresh_tokens.sql   One-time, optional cleanup script (see §6)
├── requirements.txt              Python deps for algo_service.py (pinned)
├── cities/cities_only.csv        Runtime data: the city list the app validates/searches against
├── data/admin1CodesASCII.txt     Raw GeoNames input used only by python_city.py (not read at runtime)
├── python_city.py                One-time generator script that builds cities_only.csv from GeoNames data
├── package.json / package-lock.json
├── .env.example                  Node + Python env var reference (placeholders only)
└── streamlit_app/
    ├── app.py, auth_state.py, api_client.py, config.py, cities.py, group_display.py
    ├── pages/                    1_login.py … 8_recommendations.py
    ├── requirements.txt           Streamlit-only deps
    └── .env.example
```

## 5. Prerequisites

- Node.js ≥ 18 and npm
- Python 3.11+ (tested against 3.11.15)
- PostgreSQL (any recent version; uses standard SQL + one `CREATE FUNCTION`, no exotic extensions)
- `pip` for Python dependencies

## 6. PostgreSQL database setup and schema initialization

1. Create a database (e.g. `rideshare`) and a user with privileges on it.
2. Apply the schema:
   ```bash
   psql "$DATABASE_URL" -f schema.sql
   ```
   This creates `users`, `groups`, `group_members`, `connections` (with a case-insensitive-direction unique index so A↔B is one row, not two), `refresh_tokens`, and a recursive SQL function `user_connection_degree(a, b)` used for BFS connection-degree lookups.
3. `refresh_tokens.token` stores a **SHA-256 hash** of the refresh JWT, never the raw token (see §12). `cleanup_legacy_refresh_tokens.sql` is an optional, one-time script for deleting rows written before that hashing change existed — **not needed on a fresh database**; it's a no-op if none of those legacy rows exist.
4. No ORM and no migration framework are used — `schema.sql` is the single source of truth, applied directly.

## 7. Environment variable configuration

Two separate `.env.example` files exist, matching the two components that read environment variables independently:

- **`/.env.example`** (repo root) — read by **both** the Node backend and `algo_service.py`, since they share one `.env` file in local development. Key variables:
  - `DATABASE_URL` — **must use `sslmode=require`**, not any other value (see §12 for why this specific value matters to both processes).
  - `JWT_SECRET` — long random string; rotating it invalidates every issued token.
  - `PORT` — Node's listening port (default convention here: 4000 in local dev).
  - `INTERNAL_SERVICE_SECRET` — shared secret for Node → Python calls; optional in development, **required** when `NODE_ENV=production` / `ENVIRONMENT=production`.
  - `FLASK_PORT` — `algo_service.py`'s own port (default 5000). Deliberately a **different variable name** from `PORT` — see §12, this is not interchangeable.
  - `PY_SERVICE_URL` — where Node expects to find `algo_service.py` (default `http://localhost:5000`).
- **`streamlit_app/.env.example`** — read only by the Streamlit app. Just one variable: `NODE_API_BASE_URL`. Streamlit never reads `DATABASE_URL`, `JWT_SECRET`, `INTERNAL_SERVICE_SECRET`, or anything Postgres/Python-related, by design.

Copy each `.env.example` to `.env` in its own directory and fill in real values. **Never commit either real `.env` file** — both are `.gitignore`d.

## 8. Installation

```bash
# Node backend
cd backend-rideshare
npm install

# Python recommendation service
pip install -r requirements.txt --break-system-packages   # or use a virtualenv

# Streamlit frontend
pip install -r streamlit_app/requirements.txt --break-system-packages
```

## 9. Running the three services

Each runs in its own terminal/process:

```bash
# 1. Node backend (reads /.env)
npm start                      # http://localhost:<PORT>

# 2. Python recommendation service (reads /.env)
python3 algo_service.py        # http://localhost:<FLASK_PORT, default 5000>

# 3. Streamlit frontend (reads streamlit_app/.env)
export NODE_API_BASE_URL=http://localhost:<PORT>
streamlit run streamlit_app/app.py
```

`npm run dev` / the Python service's own reload flag can be used for auto-restart during development. The deprecated legacy server has its own, separate scripts (`npm run start:legacy` / `npm run dev:legacy`) — see §12.

## 10. Running the committed tests

```bash
npm test
```

This runs `node --test src/tests/*.test.js` — Node's **built-in** test runner, no external framework. These are integration tests: they make real HTTP calls against a running backend, so **the Node backend must already be running** (`npm start`) before `npm test`, and `algo_service.py` must also be running for the one recommendations test. 11 tests cover: register/login/authenticated-request basics, refresh-token rotation and replay rejection, logout session revocation (including the stale-token and cross-user edge cases), the full ride-group lifecycle, **a concurrency test that fires 6 simultaneous join requests at a 3-open-seat ride and asserts exactly 3 succeed with the persisted member count never exceeding capacity**, connections, and a recommendations smoke test.

There is no Playwright/browser-automation suite and no Python test suite committed in this repository.

## 11. API endpoint inventory

**18 HTTP-reachable endpoints on the Node backend**: 17 functional + 1 root health check.

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/` | none | Health check |
| POST | `/register` | none | Rate-limited (auth limiter) |
| POST | `/login` | none | Rate-limited (auth limiter) |
| POST | `/token/refresh` | none (refresh token in body) | Rotates the refresh token; rate-limited |
| POST | `/logout` | access token | Revokes **all** of the caller's sessions (see §12) |
| POST | `/create-trip` | access token | Rate-limited (write) |
| POST | `/search-groups` | optional | Rate-limited (read) |
| POST | `/join-group` | access token | Transactional, row-locked; rate-limited (write) |
| POST | `/leave-group` | access token | Transactional, row-locked; rate-limited (write) |
| GET | `/my-rides` | access token | Rate-limited (read) |
| GET | `/groups/:gid` | access token | Rate-limited (read) |
| DELETE | `/groups/:gid` | access token | Creator only; rate-limited (write) |
| GET | `/cities` | none | Rate-limited (read) |
| GET | `/cities/search` | none | Rate-limited (read) |
| POST | `/connections` | access token | Rate-limited (write) |
| GET | `/connections/me` | access token | Rate-limited (read) |
| GET | `/connections/suggested` | access token | Rate-limited (read) |
| POST | `/recommendations` | access token | Rate-limited (dedicated recommendation limiter) |

`algo_service.py` additionally exposes `/health`, `/predict`, and `/reload-model` — these are **internal-only** endpoints called by Node, not part of the public API above, and are protected by `INTERNAL_SERVICE_SECRET` when configured.

## 12. Security decisions and implementation details

- **Access vs. refresh tokens are distinguished by a `type` claim** inside the JWT (`"access"` / `"refresh"`), checked on every verification — a refresh token cannot be used where an access token is expected, or vice versa.
- **Refresh tokens are single-use (rotating)**: each `/token/refresh` call deletes the presented token and issues a brand-new access+refresh pair. Every signed token (access and refresh) carries a random `jti` claim so two tokens for the same user are never byte-identical even if minted in the same second — without this, a same-second rotation could silently produce a token identical to the one it was meant to replace, defeating single-use enforcement in that narrow window. This was found and fixed during this project's security-hardening phase.
- **Refresh tokens are stored as a SHA-256 hash**, never in plaintext, so reading the database directly cannot yield a usable bearer token.
- **Logout revokes every session belonging to the authenticated caller** (derived only from their verified access token's user id), not a single token value from the request body — this closes a gap where a stale, already-rotated refresh token in the logout request would silently fail to find anything and leave the real active session untouched. A per-user Postgres advisory lock serializes logout against a concurrent token refresh for the same user, so the two operations can't race into an inconsistent state.
- **Joining/leaving a ride is a database transaction with `SELECT ... FOR UPDATE` row locking**, with the capacity check performed while holding that lock — this is what makes overbooking impossible under concurrent requests, not an application-level check alone.
- **Password hashing uses bcrypt**; the dependency is pinned to bcrypt 6, which removed a vulnerable native-binding chain (`@mapbox/node-pre-gyp` → `tar`) that older bcrypt versions depended on. Existing bcrypt-5-era password hashes remain valid — no forced resets were needed.
- **Rate limiting**: a stricter limiter on `/register`/`/login`/`/token/refresh`; separate write/read limiters (keyed by user id when authenticated, IP otherwise — chosen because many students share one campus Wi-Fi IP) on every other state-changing or read-heavy route; a dedicated, looser limiter on `/recommendations` (the one route that does real cross-process work on every call).
- **`DATABASE_URL` must use `sslmode=require`**, not `no-verify`: Node's `pg` driver is given an explicit `ssl: { rejectUnauthorized: false }` object in code and strips any `sslmode` value from the connection string before connecting, so it is unaffected either way — but `algo_service.py`'s `psycopg2` driver parses `sslmode` directly from the connection string and rejects `no-verify` outright as an invalid value. `require` is the one value both drivers accept, given this project's self-signed Postgres certificate.
- **`FLASK_PORT` is a dedicated variable, separate from `PORT`**: both processes load the same root `.env` file, and `PORT` is Node's listening port — if `algo_service.py` read the same name, it would silently try to bind to Node's port and fail with "address already in use" the moment both are run together.
- **Streamlit holds no secrets and no direct database/Python-service access** — it only ever calls the Node API with a bearer token, by design (see §2, §7).
- **`server.js` (repo root) is intentionally kept, not deleted.** It is the original, pre-refactor monolithic implementation. It is not imported by anything under `src/`, is not what `npm start`/`npm run dev` execute, and is reachable only via its own explicitly-named `start:legacy`/`dev:legacy` scripts. It has its own, older, less-hardened auth implementation (no access/refresh `type` distinction, no helmet) and **none of the security fixes above have been ported to it** — it exists purely for before/after comparison and must not be run in production.

## 13. Known limitations and remaining technical debt

- `npm audit` (including dev dependencies) still reports high-severity findings entirely inside `nodemon`'s dependency chain (`chokidar`/`semver`/`simple-update-notifier`) — a **dev-only** tool, never shipped to production, and the only available fix (`npm audit fix --force`) would force a breaking downgrade of nodemon itself. `npm audit --omit=dev` (the production dependency set) reports **zero** vulnerabilities.
- No CI/CD pipeline, no Docker/containerization, and no cloud deployment configuration exist in this repository — none of that is claimed anywhere here.
- The recommendation engine is **not** machine-learning based — it's a transparent, rule/score-driven ranking (route similarity + departure-time closeness + available seats + mutual-connection signal, computed in `algo.py`). Any description otherwise would be inaccurate.
- No automated browser/UI test suite exists for the Streamlit frontend; it was smoke-tested manually (login/register, an authenticated call, the 401-refresh-retry path) but not click-tested page by page.
- No per-device/partial session logout exists — logout revokes all of a user's sessions, since there is no multi-device session list in the UI to make partial revocation meaningful yet.
- `cleanup_legacy_refresh_tokens.sql` only matters on a database that predates the token-hashing change; irrelevant (and harmless to skip) on a fresh install.

## 14. Troubleshooting

| Symptom | Likely cause / fix |
|---|---|
| Node fails to start: `Missing required environment variable: DATABASE_URL` (or `JWT_SECRET`) | `.env` wasn't created from `.env.example`, or is missing that key. |
| `algo_service.py` logs `invalid sslmode value: "no-verify"` | `DATABASE_URL` still uses the old `sslmode=no-verify`. Change it to `sslmode=require` (one value works for both Node and Python — see §12). |
| `algo_service.py` fails with "Address already in use... Port 4000 is in use" | It picked up Node's `PORT` instead of its own. Set `FLASK_PORT` (not `PORT`) if you need a non-default port for Python. |
| Streamlit pages fail with a `NODE_API_BASE_URL` error at import time | Export `NODE_API_BASE_URL` in the shell Streamlit runs in (it is not read from a `.env` file automatically) before `streamlit run`. |
| `/recommendations` returns `503 recommendation service unavailable` | `algo_service.py` isn't running or isn't reachable at `PY_SERVICE_URL`. |
| `npm test` fails with connection errors | The Node backend (and, for the recommendations test, `algo_service.py`) must be running first — this is an integration suite against a live server, not a unit-test suite. |
| `429 Too many requests` during rapid manual testing or repeated test runs | Rate limits are real and shared per key (IP for the auth routes, uid-or-IP elsewhere) across calls within the same window; restart the Node process to reset the in-memory limiter counters, or wait out the 15-minute window. |
