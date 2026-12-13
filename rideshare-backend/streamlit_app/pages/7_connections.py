# streamlit_app/pages/7_connections.py
#
# Backend endpoints (inspected fresh from src/routes/connections.routes.js,
# connection.controller.js, connection.service.js, connection.repository.js,
# and connection.validator.js before writing this page -- not assumed from
# any earlier phase's notes):
#
#   POST /connections        body: {"other_uid": <int>}   (requireAuth)
#     -> {created: bool, message: "connection created" | "connection
#         already exists", connection: {id, u1, u2, created_at} | None}
#     "connection" is None when the edge already existed (ON CONFLICT DO
#     NOTHING returns no row). Validator rejects missing/non-numeric/out-
#     of-int4-range/non-positive other_uid; the service additionally
#     rejects other_uid == the caller's own uid -- both paths raise the
#     SAME message, "invalid other_uid" (400), by design in the backend,
#     not something to split apart here. A syntactically valid but
#     nonexistent other_uid hits the table's FK constraint on INSERT,
#     which is NOT wrapped as an AppError anywhere in this feature, so it
#     surfaces as the generic "internal server error" (500) -- a known,
#     pre-existing backend quirk, shown here exactly as the backend sends
#     it, not reinterpreted into a nicer message.
#
#   GET /connections/me      (requireAuth)
#     -> {connections: [{uid, name, gender, year}, ...]}  (sorted by name)
#
#   GET /connections/suggested   (requireAuth)
#     -> {suggested: [{uid, name, year}, ...]}  (backend's fixed-depth
#         2-hop CTE, "friend of a friend" minus existing direct
#         connections, max 20 rows) -- no mutual/degree field is returned
#         by this endpoint, so none is displayed; this page does not
#         compute one itself.
#
# There is no DELETE /connections endpoint anywhere in this backend, so
# this page has no unfriend/remove/disconnect action of any kind.

import sys
from pathlib import Path

sys.path.append(str(Path(__file__).resolve().parent.parent))

import streamlit as st

import api_client
import auth_state

st.set_page_config(page_title="Connections - RideShare", page_icon="🤝")
st.title("Connections")

if not auth_state.is_authenticated():
    st.warning("You need to be logged in to view connections.")
    st.page_link("pages/1_login.py", label="Log in", icon="🔑")
    st.stop()

current_user = auth_state.get_current_user() or {}
current_uid = current_user.get("uid")


def _render_person_row(person):
    """Renders exactly the fields the backend actually sent for one person
    -- never assumes uid/name/gender/year/etc. all exist."""
    name = person.get("name") or f"User #{person.get('uid')}"
    details = []
    if person.get("year"):
        details.append(f"Year {person['year']}")
    if person.get("gender"):
        details.append(str(person["gender"]))
    label = name
    if details:
        label += f" — {', '.join(details)}"
    st.write(f"- {label}")
    if person.get("uid") is not None:
        st.caption(f"uid: {person['uid']}")


# ---- A. My Connections ----
st.header("My connections")

my_connections_notice = st.session_state.pop("connections_notice", None)
if my_connections_notice:
    st.success(my_connections_notice)

try:
    my_result = api_client.get("/connections/me", auth=True)
except api_client.SessionExpiredError as exc:
    st.error(exc.message)
    st.page_link("pages/1_login.py", label="Log in again", icon="🔑")
    st.stop()
except api_client.ApiError as exc:
    st.error(exc.message)
    my_result = None

if my_result is not None:
    connections = my_result.get("connections") or []
    if not connections:
        st.caption("You have no connections yet.")
    else:
        with st.container(border=True):
            for person in connections:
                _render_person_row(person)

st.divider()

# ---- B. Suggested Connections ----
st.header("Suggested connections")
st.caption("People two connections away from you (a friend of a friend) who aren't your direct connection yet.")

try:
    suggested_result = api_client.get("/connections/suggested", auth=True)
except api_client.SessionExpiredError as exc:
    st.error(exc.message)
    st.page_link("pages/1_login.py", label="Log in again", icon="🔑")
    st.stop()
except api_client.ApiError as exc:
    st.error(exc.message)
    suggested_result = None

if suggested_result is not None:
    suggested = suggested_result.get("suggested") or []
    if not suggested:
        st.caption("No suggestions right now.")
    else:
        with st.container(border=True):
            for person in suggested:
                _render_person_row(person)
                uid = person.get("uid")
                if uid is not None:
                    if st.button("Add connection", key=f"suggest_add_{uid}"):
                        try:
                            add_result = api_client.post(
                                "/connections", json_body={"other_uid": uid}, auth=True
                            )
                        except api_client.SessionExpiredError as exc:
                            st.error(exc.message)
                        except api_client.ApiError as exc:
                            # e.g. "invalid other_uid", or the backend's
                            # generic 500 for a now-deleted user -- shown
                            # exactly as sent, never reworded.
                            st.error(exc.message)
                        else:
                            st.session_state["connections_notice"] = add_result.get(
                                "message", "Done."
                            )
                            st.rerun()

st.divider()

# ---- C. Add Connection (by uid) ----
st.header("Add a connection")
st.caption("Enter another user's numeric uid to connect with them directly.")

with st.form("add_connection_form"):
    other_uid_input = st.number_input(
        "Other user's uid", min_value=1, step=1, value=None, placeholder="e.g. 42"
    )
    submitted = st.form_submit_button("Add connection")

if submitted:
    # Only a cheap, obvious client-side check (a value was entered at all)
    # -- everything else (self-connection, out-of-range, nonexistent user)
    # is left to the backend, whose own message is shown below.
    if other_uid_input is None:
        st.error("Enter a uid first.")
    else:
        try:
            result = api_client.post(
                "/connections", json_body={"other_uid": int(other_uid_input)}, auth=True
            )
        except api_client.SessionExpiredError as exc:
            st.error(exc.message)
            st.page_link("pages/1_login.py", label="Log in again", icon="🔑")
        except api_client.ApiError as exc:
            # e.g. "invalid other_uid" (missing/self/out-of-range/negative),
            # or the backend's generic 500 for a nonexistent uid.
            st.error(exc.message)
        else:
            st.success(result.get("message", "Done."))
            connection = result.get("connection")
            if connection:
                st.caption(
                    f"connection id: {connection.get('id')} "
                    f"(u1={connection.get('u1')}, u2={connection.get('u2')})"
                )
