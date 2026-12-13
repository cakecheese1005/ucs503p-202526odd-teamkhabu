# streamlit_app/pages/3_create_trip.py

import sys
from pathlib import Path

sys.path.append(str(Path(__file__).resolve().parent.parent))

import datetime

import streamlit as st

import api_client
import auth_state
from cities import load_cities
from group_display import render_group_summary

st.set_page_config(page_title="Create Trip - RideShare", page_icon="🧳")
st.title("Create a trip")

if not auth_state.is_authenticated():
    st.warning("You need to be logged in to create a trip.")
    st.page_link("pages/1_login.py", label="Log in", icon="🔑")
    st.stop()

cities = load_cities()
if not cities:
    st.error("Could not load the city list from the backend. Try again shortly.")
    st.stop()

with st.form("create_trip_form"):
    col1, col2 = st.columns(2)
    with col1:
        start = st.selectbox("Start city", cities)
    with col2:
        dest = st.selectbox("Destination city", cities)

    st.caption("One of the two must be Patiala — enforced by the backend.")

    stops_text = st.text_input(
        "Stops (optional, comma-separated)",
        help="e.g. Ambala, Chandigarh. Unrecognized city names are dropped by the backend.",
    )

    capacity = st.number_input("Capacity", min_value=1, max_value=200, value=4, step=1)

    preference = st.selectbox("Ride preference", ["ALL", "FEMALE_ONLY"])

    use_departure = st.checkbox("Set a departure date/time")
    departure_date = st.date_input("Departure date", value=None) if use_departure else None
    departure_time = st.time_input("Departure time (optional)", value=None) if use_departure else None

    auto_join_creator = st.checkbox("Join this trip myself as a member", value=True)

    submitted = st.form_submit_button("Create trip")

if submitted:
    # Only the cheap, obvious client-side checks -- city validity, the
    # Patiala rule, preference enum, capacity bounds, and the FEMALE_ONLY
    # creator-gender gate are all enforced by the backend, not duplicated
    # here. Backend remains the source of truth; its own message is shown
    # on failure below.
    if not start or not dest:
        st.error("Start and destination are required.")
    else:
        body = {
            "start": start,
            "dest": dest,
            "capacity": int(capacity),
            "preference": preference,
            "auto_join_creator": bool(auto_join_creator),
        }

        stops_clean = stops_text.strip()
        if stops_clean:
            # Backend accepts an array OR a comma-separated string directly
            # -- no need to split/parse it ourselves.
            body["stops"] = stops_clean

        if use_departure and departure_date:
            if departure_time:
                # Always attach an explicit UTC offset. A date-TIME string
                # with no offset is ambiguous: /create-trip passes it
                # straight through to Postgres (interpreted in the DB
                # session's UTC timezone), while /search-groups parses the
                # same kind of string with JS `new Date()` (interpreted in
                # the Node process's own local timezone). On a deployment
                # where those two differ, an offset-less timestamp would be
                # stored as one instant by create-trip and compared against
                # a DIFFERENT instant by search-groups -- found live while
                # testing Phase 7.2 (see the Phase 7.2 report). An explicit
                # "+00:00" offset is parsed identically and correctly by
                # both Postgres and JS regardless of either process's local
                # timezone, so every departure this page sends is UTC.
                departure_dt = datetime.datetime.combine(
                    departure_date, departure_time, tzinfo=datetime.timezone.utc
                )
                body["departure"] = departure_dt.isoformat()
            else:
                # A date-only string (no time component) is UTC per the
                # ISO 8601 date-time parsing rules both Postgres and JS
                # follow -- no offset needed here.
                body["departure"] = departure_date.isoformat()
        # If the user never set a departure, "departure" is omitted
        # entirely -- preserves the backend's optional/null behavior rather
        # than sending an empty value.

        try:
            result = api_client.post("/create-trip", json_body=body, auth=True)
        except api_client.SessionExpiredError as exc:
            st.error(exc.message)
            st.page_link("pages/1_login.py", label="Log in again", icon="🔑")
        except api_client.ApiError as exc:
            # Backend's own message only -- e.g. "Invalid start city",
            # "either start or destination must be Patiala", "invalid
            # preference", "capacity must be between 1 and 200", "only
            # female users can create FEMALE_ONLY groups".
            st.error(exc.message)
        else:
            st.success(f"Trip created — group #{result.get('gid')}")
            render_group_summary(result.get("group", {}))
