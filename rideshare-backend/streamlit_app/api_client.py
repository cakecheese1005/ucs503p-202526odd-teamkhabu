# streamlit_app/api_client.py
#
# The ONLY place in this Streamlit app that makes an HTTP request. Pages
# must call request()/get()/post()/delete() here, never `requests`/`httpx`
# directly -- this is where the Bearer header, timeout, error-shape
# extraction, and the 401 -> refresh-once -> retry-once contract all live in
# one place, so every page gets that behavior identically and it only has to
# be verified correct once.
#
# Talks ONLY to config.NODE_API_BASE_URL (the Node.js backend). Never talks
# to PostgreSQL or the Python recommendation service -- those are reachable
# only from Node, and this file has no credentials or URLs for either.

import requests

import auth_state
import config

DEFAULT_TIMEOUT_SECONDS = 10


class ApiError(Exception):
    """Raised for any non-2xx response or transport failure. `message` is
    the backend's own error string (from its {ok:false, error} shape) when
    available, so pages can show it directly without inventing new text."""

    def __init__(self, message, status_code=None):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


class SessionExpiredError(ApiError):
    """Raised specifically when the session was just cleared because the
    refresh-token flow failed, or because a retried request still came back
    401 after a successful refresh. Pages can catch this separately from
    ApiError to route the user back to the login page."""

    def __init__(self, message="Session expired. Please log in again."):
        super().__init__(message, status_code=401)


def _extract_error_message(response):
    """Backend error shape is always {"ok": false, "error": "message"} --
    see src/utils/response.js's fail(). Never invent a different shape."""
    try:
        data = response.json()
    except ValueError:
        return f"The server returned an unexpected response (status {response.status_code})."
    if isinstance(data, dict) and isinstance(data.get("error"), str) and data["error"]:
        return data["error"]
    return f"Request failed (status {response.status_code})."


def _raw_request(method, path, json_body=None, params=None, use_auth_header=False):
    """Low-level call: no 401/refresh handling at all. Used both by
    request() (after it decides whether a refresh is needed) and by
    _attempt_refresh() itself. _attempt_refresh() calling this directly --
    instead of calling request() -- is exactly what keeps /token/refresh
    from ever being routed back through the auto-refresh logic and
    recursing."""
    url = f"{config.NODE_API_BASE_URL}{path}"
    headers = {}
    if use_auth_header:
        token = auth_state.get_access_token()
        if token:
            headers["Authorization"] = f"Bearer {token}"

    try:
        return requests.request(
            method,
            url,
            json=json_body,
            params=params,
            headers=headers,
            timeout=DEFAULT_TIMEOUT_SECONDS,
        )
    except requests.exceptions.RequestException as exc:
        raise ApiError(f"Could not reach the backend at {config.NODE_API_BASE_URL}: {exc}") from exc


def _attempt_refresh():
    """Tries exactly one POST /token/refresh using the CURRENT refresh token
    in session state. On success, replaces BOTH tokens (auth_state.update_
    tokens) and returns True. On any failure (network error, non-200,
    malformed body, missing fields) returns False and changes nothing in
    session state itself -- the caller (request()) is responsible for
    clearing the session on a False return.

    Deliberately bypasses request()/get()/post() -- calls _raw_request()
    directly -- so this can never trigger the 401-handling logic again."""
    refresh_token = auth_state.get_refresh_token()
    if not refresh_token:
        return False

    try:
        response = _raw_request(
            "POST",
            "/token/refresh",
            json_body={"refreshToken": refresh_token},
            use_auth_header=False,
        )
    except ApiError:
        return False

    if response.status_code != 200:
        return False

    try:
        data = response.json()
    except ValueError:
        return False

    new_access = data.get("accessToken")
    new_refresh = data.get("refreshToken")
    if not new_access or not new_refresh:
        return False

    # Replace BOTH tokens. The old refresh token is already deleted
    # server-side the instant /token/refresh used it (single-use rotation,
    # Phase 6) -- keeping it around client-side would just be a dead value.
    auth_state.update_tokens(new_access, new_refresh)
    return True


def request(method, path, json_body=None, params=None, auth=True):
    """The public entry point. `auth=True` (default) sends the current
    access token as a Bearer header and, on a 401, runs the refresh-once/
    retry-once flow below. `auth=False` is for endpoints that don't take
    (or don't need) a token, e.g. /login and /register.

    401 handling, exactly per the brief:
      1. attempt the request normally
      2. on 401: refresh once (never for /token/refresh itself)
      3. retry the ORIGINAL request once with the new access token
      4. if that retry is also 401, or the refresh itself failed: clear the
         session and raise SessionExpiredError. No further retries, ever --
         this function never calls itself and _attempt_refresh() never goes
         through this function, so there is no path to a refresh loop.
    """
    is_refresh_endpoint = path == "/token/refresh"

    response = _raw_request(method, path, json_body=json_body, params=params, use_auth_header=auth)

    if response.status_code == 401 and auth and not is_refresh_endpoint:
        if _attempt_refresh():
            response = _raw_request(method, path, json_body=json_body, params=params, use_auth_header=auth)
            if response.status_code == 401:
                auth_state.clear_session()
                raise SessionExpiredError()
        else:
            auth_state.clear_session()
            raise SessionExpiredError()

    if response.status_code >= 400:
        raise ApiError(_extract_error_message(response), response.status_code)

    try:
        return response.json()
    except ValueError:
        raise ApiError(
            f"The server returned a non-JSON response (status {response.status_code}).",
            response.status_code,
        )


def get(path, params=None, auth=True):
    return request("GET", path, params=params, auth=auth)


def post(path, json_body=None, auth=True):
    return request("POST", path, json_body=json_body, auth=auth)


def delete(path, json_body=None, auth=True):
    return request("DELETE", path, json_body=json_body, auth=auth)
