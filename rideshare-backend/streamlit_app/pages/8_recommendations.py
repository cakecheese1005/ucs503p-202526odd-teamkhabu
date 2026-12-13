# streamlit_app/pages/8_recommendations.py
#
# Backend contract (inspected fresh from src/routes/recommendation.routes.js,
# recommendation.controller.js, recommendation.service.js,
# recommendation.validator.js, and a REAL live POST /recommendations call
# against the running Node + Postgres + Python stack before writing this
# page -- not assumed from any earlier phase's notes).
#
#   POST /recommendations   (requireAuth + a dedicated rate limiter)
#   body (every field optional; backend fills in defaults/clamps):
#     desired_departure  string, optional. Passed through as-is to
#                        algo.py's own lenient parser -- not validated or
#                        reformatted here.
#     top_n              int, default 10, clamped server-side to [1, 50]
#     max_degree         int, default 5,  clamped server-side to [1, 10]
#     time_window_mins   int, default 60, clamped server-side to [1, 10080]
#     start, dest        optional city names (same validated city list as
#                        Create Trip/Search Groups); omitting them still
#                        returns recommendations, just without the
#                        route-similarity scoring dimension
#     stops              only sent when BOTH start and dest are set
#                        (comma-separated string, same as Create Trip)
#
#   -> {recommendations: [ {gid, score, seats_left, departure_dt, route,
#        route_match, mutuals: [{uid, degree, roll_no, name}, ...],
#        score_breakdown: {seat_contribution, route_contribution,
#        mutual_contribution, preference_contribution,
#        departure_contribution}}, ... ]}
#   -- confirmed live; every field below is read directly from this shape,
#   nothing assumed or invented. score/score_breakdown are the backend's
#   OWN computed numbers, displayed as-is -- never recomputed here.
#
# Errors (from recommendation.service.js, confirmed by reading it):
#   400 "user not found" / "invalid start city" / "invalid dest city"
#   503 "recommendation service unavailable"      (Python unreachable/timeout)
#   502 "recommendation service returned a malformed response" /
#       "recommendation service error" / "...unexpected response shape"
#   401 handled entirely by api_client's refresh-once/retry-once flow.
# Every message is shown exactly as the backend sends it -- never reworded,
# and no Python stack trace, secret, or internal detail ever reaches here
# (the backend's own error handler already strips all of that before this
# page ever sees a response).
#
# This page calls ONLY api_client.post("/recommendations", ..., auth=True).
# It never talks to the Python service directly, never attaches an
# INTERNAL_SERVICE_SECRET (Streamlit has no such value anywhere), and never
# reimplements any part of the scoring/graph pipeline -- it only displays
# the backend's own response.

import sys
from pathlib import Path

sys.path.append(str(Path(__file__).resolve().parent.parent))

import datetime

import streamlit as st

import api_client
import auth_state
from cities import load_cities

st.set_page_config(page_title="Recommendations - RideShare", page_icon="✨")
st.title("Recommended for you")

if not auth_state.is_authenticated():
    st.warning("You need to be logged in to see recommendations.")
    st.page_link("pages/1_login.py", label="Log in", icon="🔑")
    st.stop()

cities = load_cities()
city_options = ["Any"] + cities

with st.form("recommendations_form"):
    col1, col2 = st.columns(2)
    with col1:
        start = st.selectbox(
            "Start city (optional)", city_options,
            help="Leave as 'Any' to skip route-based matching.",
        )
    with col2:
        dest = st.selectbox("Destination city (optional)", city_options)

    stops_text = st.text_input(
        "Stops (optional, comma-separated)",
        help="Only used when both a start and destination city are set above.",
    )

    use_departure = st.checkbox("I have a preferred departure date/time")
    departure_date = st.date_input("Preferred departure date", value=None) if use_departure else None
    departure_time = st.time_input("Preferred departure time (optional)", value=None) if use_departure else None

    col3, col4, col5 = st.columns(3)
    with col3:
        top_n = st.number_input("How many recommendations", min_value=1, max_value=50, value=10, step=1)
    with col4:
        time_window_mins = st.number_input(
            "Departure time window (minutes)", min_value=1, max_value=10080, value=60, step=15,
            help="Only applies when a preferred departure is set above.",
        )
    with col5:
        max_degree = st.number_input(
            "Max connection degree", min_value=1, max_value=10, value=5, step=1,
            help="How many hops through your connections to consider for mutual-friend matching.",
        )

    submitted = st.form_submit_button("Find rides for me")


def _build_request_body():
    body = {
        "top_n": int(top_n),
        "max_degree": int(max_degree),
        "time_window_mins": int(time_window_mins),
    }
    if start != "Any":
        body["start"] = start
    if dest != "Any":
        body["dest"] = dest
    stops_clean = stops_text.strip()
    if stops_clean and start != "Any" and dest != "Any":
        body["stops"] = stops_clean
    if use_departure and departure_date:
        if departure_time:
            # Same explicit-UTC-offset reasoning as Create Trip/Search
            # Groups (see those pages' comments): an offset-less date-TIME
            # string is ambiguous between how different parts of the
            # backend interpret it, so this always attaches "+00:00".
            departure_dt = datetime.datetime.combine(
                departure_date, departure_time, tzinfo=datetime.timezone.utc
            )
            body["desired_departure"] = departure_dt.isoformat()
        else:
            body["desired_departure"] = departure_date.isoformat()
    return body


if submitted:
    st.session_state["recommendations_last_request"] = _build_request_body()

request_body = st.session_state.get("recommendations_last_request")

if request_body is None:
    st.info("Set your preferences above (all optional) and press \"Find rides for me\".")
else:
    with st.spinner("Finding rides for you..."):
        try:
            result = api_client.post("/recommendations", json_body=request_body, auth=True)
        except api_client.SessionExpiredError as exc:
            st.error(exc.message)
            st.page_link("pages/1_login.py", label="Log in again", icon="🔑")
            result = None
        except api_client.ApiError as exc:
            # Backend's own message only -- e.g. "user not found", "invalid
            # start city", "recommendation service unavailable" (503, Python
            # down/timed out), or a 502 for a malformed/unexpected response
            # from the Python service. Shown exactly as sent, never reworded
            # or expanded with internal detail.
            st.error(exc.message)
            result = None

    if result is not None:
        recommendations = result.get("recommendations") or []
        if not recommendations:
            st.info("No recommendations right now. Try widening your search above.")
        else:
            st.caption(f"{len(recommendations)} recommendation(s).")
            for rec in recommendations:
                gid = rec.get("gid")
                with st.container(border=True):
                    route = rec.get("route")
                    if route:
                        st.markdown(f"**Route:** {' → '.join(route)}")

                    col_a, col_b, col_c = st.columns(3)
                    with col_a:
                        if rec.get("score") is not None:
                            st.metric("Score", round(rec["score"], 1))
                    with col_b:
                        if rec.get("seats_left") is not None:
                            st.metric("Seats left", rec["seats_left"])
                    with col_c:
                        if rec.get("route_match"):
                            st.metric("Route match", rec["route_match"])

                    if rec.get("departure_dt"):
                        st.caption(f"Departure: {rec['departure_dt']}")

                    mutuals = rec.get("mutuals") or []
                    if mutuals:
                        with st.expander(f"Mutual connections in this group ({len(mutuals)})"):
                            for m in mutuals:
                                name = m.get("name") or (f"uid {m['uid']}" if m.get("uid") is not None else "Unknown")
                                degree = m.get("degree")
                                line = f"- {name}"
                                if degree is not None:
                                    line += f" (degree {degree})"
                                st.write(line)

                    breakdown = rec.get("score_breakdown")
                    if breakdown:
                        with st.expander("Why this recommendation?"):
                            for key, value in breakdown.items():
                                st.write(f"- {key.replace('_', ' ').capitalize()}: {round(value, 2) if isinstance(value, (int, float)) else value}")

                    if gid is not None:
                        st.caption(f"Group ID: {gid}")
                        # Reuse the existing Group Details navigation exactly
                        # as Search Groups/My Rides do -- no second group-
                        # details implementation, and no Join/Leave/Delete
                        # button duplicated here. Joining happens on the
                        # Group Details page, where the backend's own
                        # eligibility/capacity/gender/creator rules are
                        # already enforced without any client-side copy.
                        if st.button("View details", key=f"rec_view_{gid}"):
                            st.session_state["selected_group_id"] = gid
                            st.switch_page("pages/5_group_details.py")
