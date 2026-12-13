# streamlit_app/pages/1_login.py

import sys
from pathlib import Path

# Streamlit runs each pages/*.py file as its own top-level script, so this
# directory (pages/) is on sys.path but the project root (streamlit_app/) is
# not. Add it so `import api_client`/`auth_state` below resolve the same
# modules app.py uses -- one shared api_client, not a copy per page.
sys.path.append(str(Path(__file__).resolve().parent.parent))

import streamlit as st

import api_client
import auth_state

st.set_page_config(page_title="Log in - RideShare", page_icon="🔑")

st.title("Log in")

if auth_state.is_authenticated():
    st.success("You're already logged in.")
    st.page_link("app.py", label="Go to the app", icon="🚗")
else:
    with st.form("login_form"):
        email = st.text_input("Email")
        password = st.text_input("Password", type="password")
        submitted = st.form_submit_button("Log in")

    if submitted:
        if not email or not password:
            st.error("Email and password are required.")
        else:
            try:
                result = api_client.post(
                    "/login",
                    json_body={"email": email, "password": password},
                    auth=False,
                )
            except api_client.ApiError as exc:
                # Show the backend's own error message only -- never a
                # stack trace or request internals.
                st.error(exc.message)
            else:
                auth_state.set_session(
                    user=result.get("user"),
                    access_token=result.get("accessToken"),
                    refresh_token=result.get("refreshToken"),
                )
                st.success("Logged in. Redirecting...")
                st.switch_page("app.py")

    st.divider()
    st.page_link("pages/2_register.py", label="Need an account? Register", icon="📝")
