# streamlit_app/pages/4_search_groups.py
#
# POST /search-groups is public/optional-auth on the backend: this page
# must work fully logged out, and must not force a login just to search.

import sys
from pathlib import Path

sys.path.append(str(Path(__file__).resolve().parent.parent))

import datetime

import streamlit as st

import api_client
import auth_state
from cities import load_cities
from group_display import render_group_summary

st.set_page_config(page_title="Search Groups - RideShare", page_icon="🔎")
st.title("Search rides")

if not auth_state.is_authenticated():
    st.caption("Browsing as a guest — log in to join a ride.")

cities = load_cities()
city_options = ["Any"] + cities

with st.form("search_groups_form"):
    col1, col2 = st.columns(2)
    with col1:
        start = st.selectbox("Start city", city_options)
    with col2:
        dest = st.selectbox("Destination city", city_options)

    preference = st.selectbox("Preference", ["Any", "ALL", "FEMALE_ONLY"])

    # The backend's own field is named "max_size", but its actual behavior
    # (group.service.js -> parseSearchQuery -> candidatesFilter.minCapacity)
    # filters for groups whose capacity is AT LEAST this value -- i.e. it's
    # a minimum-capacity filter despite the field name. The wire field sent
    # below is still "max_size" (unchanged, per the backend contract); only
    # the UI label/help text is written to reflect what it actually does,
    # per the brief's "do not rename it to something misleading".
    max_size = st.number_input(
        "Minimum group capacity (optional)",
        min_value=0, max_value=200, value=0, step=1,
        help="Backend's max_size filter — despite the name, it returns groups "
             "with capacity at least this value. 0 = no filter.",
    )

    use_departure = st.checkbox("Filter by departure date/time")
    departure_date = st.date_input("Departure date", value=None) if use_departure else None
    departure_time = st.time_input("Departure time (optional)", value=None) if use_departure else None
    scope_choice = (
        st.radio("Match scope", ["Within time window", "Same day"], horizontal=True)
        if use_departure else "Within time window"
    )
    time_window_mins = (
        st.number_input("Time window (minutes)", min_value=1, max_value=10080, value=60, step=15)
        if (use_departure and scope_choice == "Within time window") else 60
    )

    submitted = st.form_submit_button("Search")


def _build_search_body():
    body = {}
    if start != "Any":
        body["start"] = start
    if dest != "Any":
        body["dest"] = dest
    if preference != "Any":
        body["preference"] = preference
    if max_size:
        body["max_size"] = int(max_size)
    if use_departure and departure_date:
        if departure_time:
            # Explicit UTC offset -- see the matching comment in
            # pages/3_create_trip.py. /search-groups parses this field with
            # JS `new Date()`, which treats an offset-less date-TIME string
            # as the Node process's own local time; attaching "+00:00"
            # makes it parse as the same UTC instant the group's own
            # departure_date was stored as (also discussed in the Phase 7.2
            # report), regardless of the server's local timezone.
            departure_dt = datetime.datetime.combine(
                departure_date, departure_time, tzinfo=datetime.timezone.utc
            )
            body["departure"] = departure_dt.isoformat()
        else:
            body["departure"] = departure_date.isoformat()
        if scope_choice == "Same day":
            body["scope"] = "day"
        else:
            body["time_window_mins"] = int(time_window_mins)
    return body


if submitted:
    st.session_state["search_groups_last_query"] = _build_search_body()

# Phase 7.3: a one-time notice for actions that land back here, e.g. a
# successful delete from Group Details. Plain lightweight UI state, not
# group/database data.
notice = st.session_state.pop("search_groups_notice", None)
if notice:
    st.success(notice)

just_joined = st.session_state.pop("search_groups_just_joined", None)
if just_joined:
    st.success(f"Joined group #{just_joined.get('gid')}.")
    with st.container(border=True):
        render_group_summary(just_joined)
    st.divider()

query = st.session_state.get("search_groups_last_query")

if query is None:
    st.info("Set your filters above and press Search.")
else:
    # auth=False when logged out -> no Authorization header is sent at all
    # (matches the brief: call /search-groups without Authorization when
    # logged out). auth=True when logged in -> sends the Bearer token and
    # gets the normal 401 -> refresh -> retry handling from api_client,
    # unchanged, for free.
    is_logged_in = auth_state.is_authenticated()
    try:
        result = api_client.post("/search-groups", json_body=query, auth=is_logged_in)
    except api_client.SessionExpiredError as exc:
        st.error(exc.message)
        st.page_link("pages/1_login.py", label="Log in again", icon="🔑")
        result = None
    except api_client.ApiError as exc:
        st.error(exc.message)
        result = None

    if result is not None:
        groups = result.get("groups", [])
        if not groups:
            st.info("No matching rides found.")
        for group in groups:
            gid = group.get("gid")
            with st.container(border=True):
                render_group_summary(group)

                if st.button("View details", key=f"search_view_{gid}"):
                    st.session_state["selected_group_id"] = gid
                    st.switch_page("pages/5_group_details.py")

                is_member = bool(group.get("is_member"))
                seats_left = group.get("seats_left")

                if is_member:
                    st.caption("You're already in this group.")
                elif not is_logged_in:
                    st.page_link("pages/1_login.py", label="Log in to join", icon="🔑")
                elif seats_left is not None and seats_left <= 0:
                    st.caption("This group is full.")
                else:
                    if st.button("Join", key=f"join_{gid}"):
                        try:
                            join_result = api_client.post(
                                "/join-group", json_body={"gid": gid}, auth=True
                            )
                        except api_client.SessionExpiredError as exc:
                            st.error(exc.message)
                        except api_client.ApiError as exc:
                            # e.g. "group full", "already a member",
                            # "female-only group", "creator cannot join own group"
                            st.error(exc.message)
                        else:
                            # Store the backend's own returned group so it
                            # can be shown once on rerun, then re-run the
                            # same search query (above) so seats_left/
                            # is_member reflect fresh backend state -- never
                            # decremented/mutated locally.
                            st.session_state["search_groups_just_joined"] = join_result.get(
                                "group", {"gid": gid}
                            )
                            st.rerun()
