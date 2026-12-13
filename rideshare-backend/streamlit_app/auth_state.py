# streamlit_app/auth_state.py
#
# The ONLY place session/auth data is stored: st.session_state (per-session,
# server-side, in Streamlit's own process memory). Never a cookie, query
# param, URL, localStorage, file, or log line -- per the Phase 7 brief,
# tokens must remain in st.session_state and nowhere else.

import streamlit as st

_ACCESS_TOKEN_KEY = "rideshare_access_token"
_REFRESH_TOKEN_KEY = "rideshare_refresh_token"
_USER_KEY = "rideshare_user"


def _ensure_initialized():
    if _ACCESS_TOKEN_KEY not in st.session_state:
        st.session_state[_ACCESS_TOKEN_KEY] = None
    if _REFRESH_TOKEN_KEY not in st.session_state:
        st.session_state[_REFRESH_TOKEN_KEY] = None
    if _USER_KEY not in st.session_state:
        st.session_state[_USER_KEY] = None


def set_session(user, access_token, refresh_token):
    """Called on successful /register or /login. Stores all three values
    the backend returns in that response."""
    _ensure_initialized()
    st.session_state[_USER_KEY] = user
    st.session_state[_ACCESS_TOKEN_KEY] = access_token
    st.session_state[_REFRESH_TOKEN_KEY] = refresh_token


def update_tokens(access_token, refresh_token):
    """Called ONLY by api_client's refresh flow, after a successful
    POST /token/refresh. Replaces BOTH tokens -- the backend rotates the
    refresh token on every use (the old one is deleted server-side the
    instant it's presented), so the old refresh token must never be kept
    around after this runs. `user` is left untouched; /token/refresh does
    not return a user object."""
    _ensure_initialized()
    st.session_state[_ACCESS_TOKEN_KEY] = access_token
    st.session_state[_REFRESH_TOKEN_KEY] = refresh_token


def is_authenticated():
    _ensure_initialized()
    return bool(st.session_state[_ACCESS_TOKEN_KEY]) and bool(st.session_state[_USER_KEY])


def get_access_token():
    _ensure_initialized()
    return st.session_state[_ACCESS_TOKEN_KEY]


def get_refresh_token():
    _ensure_initialized()
    return st.session_state[_REFRESH_TOKEN_KEY]


def get_current_user():
    _ensure_initialized()
    return st.session_state[_USER_KEY]


def clear_session():
    """Used by logout AND by api_client when refresh/retry both fail. Wipes
    all three values -- no stale token is ever left behind."""
    _ensure_initialized()
    st.session_state[_ACCESS_TOKEN_KEY] = None
    st.session_state[_REFRESH_TOKEN_KEY] = None
    st.session_state[_USER_KEY] = None
