# streamlit_app/pages/2_register.py

import sys
from pathlib import Path

sys.path.append(str(Path(__file__).resolve().parent.parent))

import streamlit as st

import api_client
import auth_state

st.set_page_config(page_title="Register - RideShare", page_icon="📝")

st.title("Register")

if auth_state.is_authenticated():
    st.success("You're already logged in.")
    st.page_link("app.py", label="Go to the app", icon="🚗")
else:
    with st.form("register_form"):
        name = st.text_input("Name")
        roll_no = st.text_input("Roll number")
        email = st.text_input("Email (must be your @thapar.edu address)")
        password = st.text_input("Password (min 8 characters)", type="password")

        st.caption("Optional")
        gender = st.selectbox("Gender", ["", "M", "F"])
        year = st.selectbox("Year", ["", 1, 2, 3, 4, 5, 6])
        contact_number = st.text_input("Contact number")

        submitted = st.form_submit_button("Register")

    if submitted:
        # Only the minimal, cheap-to-check-client-side rules are duplicated
        # here (required fields, password length) purely for a faster
        # feedback loop. Email-domain, gender enum, year range, and
        # roll_no/email-already-exists are all left to the backend, which
        # remains the single source of truth and returns its own message
        # via ApiError below -- not re-implemented here.
        if not name or not roll_no or not email or not password:
            st.error("Name, roll number, email and password are required.")
        elif len(password) < 8:
            st.error("Password must be at least 8 characters.")
        else:
            body = {
                "name": name,
                "rollNo": roll_no,
                "email": email,
                "password": password,
            }
            if gender:
                body["gender"] = gender
            if year:
                body["year"] = year
            if contact_number:
                body["contact_number"] = contact_number

            try:
                result = api_client.post("/register", json_body=body, auth=False)
            except api_client.ApiError as exc:
                st.error(exc.message)
            else:
                auth_state.set_session(
                    user=result.get("user"),
                    access_token=result.get("accessToken"),
                    refresh_token=result.get("refreshToken"),
                )
                st.success("Registered and logged in. Redirecting...")
                st.switch_page("app.py")

    st.divider()
    st.page_link("pages/1_login.py", label="Already have an account? Log in", icon="🔑")
