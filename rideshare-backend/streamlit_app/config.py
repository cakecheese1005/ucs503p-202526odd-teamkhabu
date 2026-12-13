# streamlit_app/config.py
#
# The ONLY configuration Streamlit reads. Per the Phase 7 brief: Streamlit
# must know the Node API's base URL and NOTHING else server-side --
# DATABASE_URL, JWT_SECRET, INTERNAL_SERVICE_SECRET, PY_SERVICE_URL and any
# PostgreSQL credentials are deliberately never read here, never passed in
# here, and never referenced anywhere else in streamlit_app/. Streamlit talks
# only to the Node.js API; it has no business knowing how Node reaches
# Postgres or the Python recommendation service.
#
# NODE_API_BASE_URL is read from a plain OS environment variable. This file
# does not load a .env file itself (no python-dotenv dependency -- see
# requirements.txt for why that's deliberately not added). Export the
# variable yourself before running Streamlit, e.g.:
#   export NODE_API_BASE_URL=http://localhost:3000
#   streamlit run streamlit_app/app.py
# .env.example documents the value to use; copy it into your shell profile,
# a sourced .env, or however you normally manage local env vars.

import os

_raw = os.environ.get("NODE_API_BASE_URL")

if not _raw or not _raw.strip():
    raise RuntimeError(
        "NODE_API_BASE_URL environment variable is not set. "
        "Streamlit needs the Node.js backend's base URL to do anything "
        "(e.g. NODE_API_BASE_URL=http://localhost:4000). "
        "See streamlit_app/.env.example."
    )

# Strip exactly one trailing slash (and any further trailing slashes), so
# api_client.py can safely do f\"{NODE_API_BASE_URL}{path}\" with a
# leading-slash path and never produce \"http://host//login\".
NODE_API_BASE_URL = _raw.strip().rstrip("/")
