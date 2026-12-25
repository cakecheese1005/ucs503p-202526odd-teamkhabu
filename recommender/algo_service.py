from dotenv import load_dotenv
load_dotenv()

import os
import json
import logging
import threading
import atexit
from typing import Dict, Any
from flask import Flask, request, jsonify
from flask_cors import CORS
from psycopg2 import pool
import psycopg2.extras

# algo.py imports load_data from this module, so algo is imported lazily
# inside /predict to avoid a circular import.

LOG_LEVEL = os.getenv("LOG_LEVEL", "INFO")
logging.basicConfig(level=LOG_LEVEL)
logger = logging.getLogger(__name__)

# Shared secret for Node -> recommender calls (X-Internal-Secret).
# /health stays open for health checks. Required in production.
ENVIRONMENT = os.getenv("ENVIRONMENT", "development")
INTERNAL_SERVICE_SECRET = os.getenv("INTERNAL_SERVICE_SECRET")

if not INTERNAL_SERVICE_SECRET:
    if ENVIRONMENT == "production":
        # Fail fast at import time, before the Flask app is even built, so
        # this crashes the SAME way under `python3 algo_service.py` and
        # under a gunicorn worker (`gunicorn algo_service:app`) — a worker
        # that can't import the module never serves a request.
        raise RuntimeError(
            "INTERNAL_SERVICE_SECRET is not set. This is required when "
            "ENVIRONMENT=production so /predict and /reload-model cannot "
            "run unauthenticated. Set INTERNAL_SERVICE_SECRET to a long "
            "random value shared with the Node backend (see .env.example) "
            "and restart."
        )
    logger.warning(
        "DEVELOPMENT ONLY: INTERNAL_SERVICE_SECRET is not set, so /predict "
        "and /reload-model are reachable by anyone who can reach this "
        "service's port, with no internal-auth check at all. This is only "
        "tolerated because ENVIRONMENT is not 'production'. Set "
        "INTERNAL_SERVICE_SECRET (and the matching value on the Node side) "
        "before deploying with ENVIRONMENT=production — startup will "
        "refuse to proceed without it there."
    )

def _internal_auth_ok() -> bool:
    if not INTERNAL_SERVICE_SECRET:
        return True  # not configured -> open, see note above
    return request.headers.get("X-Internal-Secret") == INTERNAL_SERVICE_SECRET

PGHOST = os.environ.get("PGHOST")
PGPORT = int(os.environ.get("PGPORT", 5432)) if os.environ.get("PGPORT") else 5432
PGDATABASE = os.environ.get("PGDATABASE", os.environ.get("DB_NAME", "rideshare"))
PGUSER = os.environ.get("PGUSER")
PGPASSWORD = os.environ.get("PGPASSWORD")
DATABASE_URL = os.environ.get("DATABASE_URL")

_pool_lock = threading.Lock()
_conn_pool = None

def get_pool():
    global _conn_pool
    with _pool_lock:
        if _conn_pool is None:
            if DATABASE_URL:
                logger.info("Creating connection pool from DATABASE_URL")
                _conn_pool = pool.SimpleConnectionPool(1, 10, dsn=DATABASE_URL)
            else:
                logger.info("Creating connection pool from PGHOST/PGUSER/PGDATABASE")
                _conn_pool = pool.SimpleConnectionPool(
                    1, 10,
                    host=PGHOST or "localhost",
                    port=PGPORT,
                    database=PGDATABASE,
                    user=PGUSER or "postgres",
                    password=PGPASSWORD or ""
                )
        return _conn_pool

def _get_conn():
    p = get_pool()
    return p.getconn()

def _put_conn(conn):
    p = get_pool()
    p.putconn(conn)

def close_pool():
    global _conn_pool
    with _pool_lock:
        if _conn_pool is not None:
            try:
                _conn_pool.closeall()
            except Exception as e:
                logger.exception("Error closing pool: %s", e)
            _conn_pool = None

atexit.register(close_pool)

def load_data() -> Dict[str, Any]:
    # Full load, used by algo.py's __main__ and as a fallback.
    conn = _get_conn()
    try:
        cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
        try:
            cur.execute("SELECT uid, roll_no, name, email, gender, year, contact_number FROM users")
            users = cur.fetchall() or []
            cur.execute("SELECT gid, start, dest, stops, departure_date, capacity, preference, created_by FROM groups")
            groups = cur.fetchall() or []
            cur.execute("SELECT gid, uid, role, is_admin, joined_at FROM group_members")
            gm_rows = cur.fetchall() or []
            group_members = {}
            for r in gm_rows:
                gid = r['gid']
                group_members.setdefault(gid, []).append({
                    "uid": r['uid'],
                    "role": r.get('role'),
                    "is_admin": r.get('is_admin'),
                    "joined_at": r.get('joined_at')
                })
            cur.execute("SELECT u1 AS uid_a, u2 AS uid_b FROM connections")
            conn_rows = cur.fetchall() or []
            connections = [{"uid_a": r.get("uid_a"), "uid_b": r.get("uid_b")} for r in conn_rows]
            return {"users": users, "groups": groups, "group_members": group_members, "connections": connections}
        finally:
            cur.close()
    finally:
        _put_conn(conn)


# Hybrid cache: users/connections change rarely, so they're cached;
# groups/members change on every join/leave, so they're read fresh.
def load_static_data() -> Dict[str, Any]:
    conn = _get_conn()
    try:
        cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
        try:
            cur.execute("SELECT uid, roll_no, name, email, gender, year, contact_number FROM users")
            users = cur.fetchall() or []
            cur.execute("SELECT u1 AS uid_a, u2 AS uid_b FROM connections")
            conn_rows = cur.fetchall() or []
            connections = [{"uid_a": r.get("uid_a"), "uid_b": r.get("uid_b")} for r in conn_rows]
            return {"users": users, "connections": connections}
        finally:
            cur.close()
    finally:
        _put_conn(conn)


def load_dynamic_data() -> Dict[str, Any]:
    conn = _get_conn()
    try:
        cur = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
        try:
            cur.execute("SELECT gid, start, dest, stops, departure_date, capacity, preference, created_by FROM groups")
            groups = cur.fetchall() or []
            cur.execute("SELECT gid, uid, role, is_admin, joined_at FROM group_members")
            gm_rows = cur.fetchall() or []
            group_members = {}
            for r in gm_rows:
                gid = r['gid']
                group_members.setdefault(gid, []).append({
                    "uid": r['uid'],
                    "role": r.get('role'),
                    "is_admin": r.get('is_admin'),
                    "joined_at": r.get('joined_at')
                })
            return {"groups": groups, "group_members": group_members}
        finally:
            cur.close()
    finally:
        _put_conn(conn)


app = Flask(__name__)
CORS(app, origins=os.getenv("CORS_ORIGIN", "*"))
# Same 1 MB body limit as the Node API.
app.config["MAX_CONTENT_LENGTH"] = 1 * 1024 * 1024
_cached_data = {"static": None, "static_loaded_at": None}

@app.route("/health", methods=["GET"])
def health():
    try:
        conn = _get_conn()
        try:
            cur = conn.cursor()
            cur.execute("SELECT 1")
            cur.fetchone()
        finally:
            try:
                cur.close()
            except Exception:
                pass
            _put_conn(conn)
    except Exception as e:
        logger.exception("DB health check failed")
        return jsonify({"ok": False, "error": "db_unavailable"}), 500
    model_loaded = bool(_cached_data["static"])
    return jsonify({"ok": True, "model_loaded": model_loaded}), 200

@app.route("/reload-model", methods=["POST"])
def reload_model():
    # Reloads the cached users/connections.
    if not _internal_auth_ok():
        return jsonify({"ok": False, "error": "forbidden"}), 403
    try:
        d = load_static_data()
        _cached_data["static"] = d
        import time
        _cached_data["static_loaded_at"] = time.time()
        logger.info("Static data reloaded: users=%d", len(d.get("users", [])))
        return jsonify({"ok": True, "msg": "static data reloaded", "users": len(d.get("users", []))}), 200
    except Exception as e:
        logger.exception("reload_model failed")
        return jsonify({"ok": False, "error": "reload_failed"}), 500

@app.route("/predict", methods=["POST"])
def predict():
    # Error responses never include stack traces; details go to the log.
    if not _internal_auth_ok():
        return jsonify({"ok": False, "error": "forbidden"}), 403
    try:
        payload = request.get_json(force=True, silent=True)
        if payload is None:
            return jsonify({"ok": False, "error": "empty json body"}), 400

        seeker_roll = payload.get("seeker_roll")
        if not seeker_roll:
            return jsonify({"ok": False, "error": "seeker_roll is required"}), 400

        desired_departure = payload.get("desired_departure")

        def _int_or(value, default):
            try:
                return int(value)
            except (TypeError, ValueError):
                return default

        def _str_or_none(value):
            return value if isinstance(value, str) and value.strip() else None

        def _stop_list_or_none(value):
            if isinstance(value, list):
                cleaned = [s for s in value if isinstance(s, str) and s.strip()]
                return cleaned or None
            return None

        top_n = _int_or(payload.get("top_n"), 10)
        max_degree = _int_or(payload.get("max_degree"), 5)
        time_window_mins = _int_or(payload.get("time_window_mins"), 60)
        seeker_start = _str_or_none(payload.get("seeker_start"))
        seeker_dest = _str_or_none(payload.get("seeker_dest"))
        seeker_stops = _stop_list_or_none(payload.get("seeker_stops"))

        from algo import recommend_for_seeker_with_degrees  # deferred: see import note above

        try:
            if _cached_data["static"] is None:
                _cached_data["static"] = load_static_data()
            dynamic = load_dynamic_data()
            combined_data = {**_cached_data["static"], **dynamic}

            recommendations = recommend_for_seeker_with_degrees(
                seeker_roll,
                desired_departure=desired_departure,
                top_n=top_n,
                max_degree=max_degree,
                time_window_mins=time_window_mins,
                seeker_start=seeker_start,
                seeker_dest=seeker_dest,
                seeker_stops=seeker_stops,
                data=combined_data,
            )
        except Exception:
            logger.exception("predict: recommend_for_seeker_with_degrees failed")
            return jsonify({"ok": False, "error": "recommendation_failed"}), 500

        # recommend_for_seeker_with_degrees returns datetime objects
        # (departure_dt) that Flask's jsonify cannot serialize directly.
        # Same default=str convention algo.py's own __main__ block already
        # uses — not a new serialization scheme.
        safe_recommendations = json.loads(json.dumps(recommendations, default=str))

        return jsonify({"ok": True, "recommendations": safe_recommendations}), 200
    except Exception:
        logger.exception("predict unhandled error")
        return jsonify({"ok": False, "error": "internal_error"}), 500

if __name__ == "__main__":
    # FLASK_PORT, not PORT: both services read the same .env and PORT is Node's.
    port = int(os.getenv("FLASK_PORT", 5000))
    debug = os.getenv("FLASK_DEBUG", "0") == "1"
    try:
        _cached_data["static"] = load_static_data()
        logger.info("Initial static data loaded (users=%d)", len(_cached_data["static"].get("users", [])))
    except Exception as e:
        logger.warning("Initial static data load failed: %s", e)
    app.run(host="0.0.0.0", port=port, debug=debug)
