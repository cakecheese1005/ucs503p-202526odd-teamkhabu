# streamlit_app/pages/6_my_rides.py
#
# GET /my-rides requires auth (requireAuth). Response shape, verified fresh
# from group.service.js's getMyRides(): {created: {upcoming, past}, joined:
# {upcoming, past}}, each a list of the same group shape every other group
# endpoint returns. Note: a creator who auto-joined their own trip (the
# default) appears in BOTH "created" and "joined" -- findJoinedGidsByUser()
# queries group_members with no exclusion for self-created rows (verified
# in group.repository.js). This page renders each bucket independently and
# does not try to de-duplicate that -- it's the backend's actual behavior,
# not something to "fix" on the frontend.

import sys
from pathlib import Path

sys.path.append(str(Path(__file__).resolve().parent.parent))

import streamlit as st

import api_client
import auth_state
from group_display import render_group_summary

st.set_page_config(page_title="My Rides - RideShare", page_icon="🧾")
st.title("My rides")

if not auth_state.is_authenticated():
    st.warning("You need to be logged in to view your rides.")
    st.page_link("pages/1_login.py", label="Log in", icon="🔑")
    st.stop()

try:
    result = api_client.get("/my-rides", auth=True)
except api_client.SessionExpiredError as exc:
    st.error(exc.message)
    st.page_link("pages/1_login.py", label="Log in again", icon="🔑")
    st.stop()
except api_client.ApiError as exc:
    st.error(exc.message)
    st.stop()

current_user = auth_state.get_current_user() or {}
current_uid = current_user.get("uid")


def _render_ride_card(group, section_key):
    gid = group.get("gid")
    with st.container(border=True):
        render_group_summary(group, current_uid=current_uid)
        # section_key keeps the widget key unique even when the same gid
        # appears in both "created" and "joined" (see the note above).
        if st.button("View details", key=f"myrides_view_{section_key}_{gid}"):
            st.session_state["selected_group_id"] = gid
            st.switch_page("pages/5_group_details.py")


def _render_section(title, bucket, section_key):
    st.subheader(title)
    upcoming = bucket.get("upcoming") or []
    past = bucket.get("past") or []

    if not upcoming and not past:
        st.caption("Nothing here yet.")
        return

    if upcoming:
        st.markdown(f"**Upcoming ({len(upcoming)})**")
        for group in upcoming:
            _render_ride_card(group, f"{section_key}_upcoming")

    if past:
        with st.expander(f"Past ({len(past)})"):
            for group in past:
                _render_ride_card(group, f"{section_key}_past")


created = result.get("created") or {}
joined = result.get("joined") or {}

_render_section("Trips you created", created, "created")
st.divider()
_render_section("Trips you've joined", joined, "joined")
