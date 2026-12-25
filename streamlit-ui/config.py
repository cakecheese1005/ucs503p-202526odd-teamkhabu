# The only config Streamlit reads is the Node API base URL. It never
# touches DB credentials or service secrets.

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
