# streamlit_app/app.py
#
# Application shell. Phase 7.1 added login/register/logout. Phase 7.2 added
# Create Trip and Search Groups. Phase 7.3 added My Rides (Group Details has
# no standing nav entry -- it's only reached via a "View details" button,
# per the brief: "Group Details only when a group is selected / accessed").
# Phase 7.4 added Connections. Phase 7.5 adds Recommendations.

import streamlit as st

import api_client
import auth_state

st.set_page_config(page_title="RideShare", page_icon="🚗")


def _do_logout():
    """Calls POST /logout with the current access token (Authorization
    header, added automatically by api_client) and refresh token (body).
    Regardless of whether that call succeeds -- network error, the token
    already being invalid, anything -- local session state is cleared in
    the `finally` below. No stale token is ever left in st.session_state."""
    refresh_token = auth_state.get_refresh_token()
    try:
        if refresh_token:
            api_client.post("/logout", json_body={"refreshToken": refresh_token}, auth=True)
    except api_client.ApiError:
        pass
    finally:
        auth_state.clear_session()


def _render_authenticated_shell():
    user = auth_state.get_current_user() or {}
    display_name = user.get("name") or user.get("email") or "there"

    st.sidebar.success(f"Logged in as {display_name}")
    if user.get("roll_no"):
        st.sidebar.caption(user["roll_no"])
    if st.sidebar.button("Log out"):
        _do_logout()
        st.rerun()

    st.title("RideShare")
    st.write(f"Welcome, **{display_name}**.")

    col1, col2, col3, col4, col5 = st.columns(5)
    with col1:
        st.page_link("pages/3_create_trip.py", label="Create a trip", icon="🧳")
    with col2:
        st.page_link("pages/4_search_groups.py", label="Search rides", icon="🔎")
    with col3:
        st.page_link("pages/6_my_rides.py", label="My rides", icon="🧾")
    with col4:
        st.page_link("pages/7_connections.py", label="Connections", icon="🤝")
    with col5:
        st.page_link("pages/8_recommendations.py", label="Recommendations", icon="✨")


def _render_logged_out_shell():
    st.title("RideShare")
    st.write("Please log in or register to continue, or search rides as a guest.")
    st.page_link("pages/1_login.py", label="Log in", icon="🔑")
    st.page_link("pages/2_register.py", label="Register", icon="📝")
    st.page_link("pages/4_search_groups.py", label="Search rides (no login required)", icon="🔎")


def main():
    if auth_state.is_authenticated():
        _render_authenticated_shell()
    else:
        _render_logged_out_shell()


if __name__ == "__main__":
    main()
