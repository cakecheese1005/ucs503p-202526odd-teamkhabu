# Campus RideShare

Ride-sharing for Thapar University students. Post a trip, find people going the same way, and join a group, instead of coordinating cab shares in unmanaged WhatsApp groups.

> **Status:** the backend is complete and tested. A React + TypeScript frontend, Docker setup and AWS deployment are in progress. The current UI is a Streamlit prototype (`streamlit-ui/`).

## Features

- **Trips:** create a ride (start → destination, optional stops, capacity, departure time) and search by route and time window
- **Capacity-safe joining:** a ride can never be overbooked, even when many users join at once
- **Connections:** connect with other riders; see mutual connections on each ride
- **Female-only rides:** a ride can be restricted to female riders
- **Recommendations:** rides ranked by route match, departure time, free seats and connection closeness
- **Auth:** `@thapar.edu` emails only, JWT access tokens and rotating refresh tokens

## Architecture

```
Client (Streamlit now, React next)
        │  HTTP / JSON
        ▼
Node.js + Express API ──────────► Recommender (Python / Flask, internal only)
        │                                 │
        ▼                                 ▼
               PostgreSQL (shared)
```

The backend is layered: **routes → controllers → services → repositories**.
- Controllers only translate HTTP.
- Services hold business rules and transactions.
- Repositories hold all SQL.

## Interesting bits

**Concurrency-safe joins.** Joining a ride runs in a transaction that locks the group row (`SELECT … FOR UPDATE`), checks capacity, then inserts. The test suite fires more simultaneous join requests than there are seats and asserts capacity is never exceeded.

**Refresh-token rotation.**
- Every refresh issues a new token pair and deletes the old refresh token, so each token works only once.
- Only a SHA-256 hash of each token is stored, so a DB leak doesn't expose usable tokens.
- Tokens carry a `type` claim, so a refresh token can't be used as an access token.
- Logout revokes all of the user's sessions.

**Connection graph in SQL.** Connection degree between two users is a breadth-first search written as a recursive CTE (`user_connection_degree()` in `db/schema.sql`).

**Hybrid caching in the recommender.**
- Users and connections change rarely, so they're cached.
- Groups and members change on every join/leave, so they're always read fresh.
- The API tells the recommender to reload its cache after a register or new connection.

**Hardening.**
- Rate limits per user (falling back to per IP) for auth, write, read and recommendation routes.
- `helmet` security headers.
- Input bounds that match DB column widths.
- A shared secret on internal service calls.

## Tech stack

| Layer | Tech |
|---|---|
| API | Node.js, Express, node-postgres |
| Auth | JWT, bcrypt |
| Security | helmet, express-rate-limit, CORS allowlist |
| Database | PostgreSQL |
| Recommender | Python, Flask, psycopg2 |
| Tests | Node's built-in `node:test` (integration tests over HTTP) |

## Project structure

```
backend/       Node + Express API (src/, db/schema.sql, data/cities.csv)
recommender/   Python ride-scoring service
streamlit-ui/  Prototype UI (to be replaced by React)
scripts/       build_cities.py (regenerates data/cities.csv from GeoNames)
docs/          Project report, need analysis, feasibility study, presentations
```

## Run locally

**Prerequisites:** Node 18+, Python 3.11+, PostgreSQL.

```bash
# 1. Database
createdb rideshare
psql -d rideshare -f backend/db/schema.sql

# 2. API (http://localhost:4000)
cd backend
cp .env.example .env      # set DATABASE_URL and JWT_SECRET
npm install
npm start

# 3. Recommender (http://localhost:5000)
cd recommender
cp .env.example .env      # same DATABASE_URL
pip install -r requirements.txt
python algo_service.py

# 4. UI
cd streamlit-ui
pip install -r requirements.txt
NODE_API_BASE_URL=http://localhost:4000 streamlit run app.py
```

**Tests:** with the API and recommender running, run `cd backend && npm test`.

## API

| Method | Path | Auth |
|---|---|---|
| POST | `/register`, `/login`, `/token/refresh` | — |
| POST | `/logout` | required |
| POST | `/create-trip`, `/join-group`, `/leave-group` | required |
| POST | `/search-groups` | optional |
| GET | `/my-rides`, `/groups/:gid` | required |
| DELETE | `/groups/:gid` | required (creator) |
| POST | `/connections` | required |
| GET | `/connections/me`, `/connections/suggested` | required |
| POST | `/recommendations` | required |
| GET | `/cities`, `/cities/search?q=` | — |

## Roadmap

- [ ] React + TypeScript frontend
- [ ] Port the recommender into the Node API
- [ ] Docker + docker-compose
- [ ] GitHub Actions CI
- [ ] AWS deployment (EC2, RDS, S3 + CloudFront)

## Team

Built by Team Khaabu for UCS503 Software Engineering, Thapar Institute of Engineering & Technology (2025).

**My contributions:** <!-- fill in: e.g. backend architecture and refactor, auth, concurrency-safe joins, tests -->
