# streamlit_app/pages/5_group_details.py
#
# GET /groups/:gid requires auth (requireAuth on the backend) -- confirmed
# fresh from src/routes/groups.routes.js and group.service.js before writing
# this page. The backend does NOT restrict viewing to members/creator: ANY
# authenticated user can view ANY existing group's details (no 403 case for
# "not your group" on the GET). Only two outcomes exist beyond success:
# 401 (handled entirely by api_client's refresh flow) and 404 "group not
# found" for a bad/nonexistent gid.

import sys
from pathlib import Path

sys.path.append(str(Path(__file__).resolve().parent.parent))

import streamlit as st

import api_client
import auth_state
from group_display import render_group_summary

st.set_page_config(page_title="Group Details - RideShare", page_icon="📋")
st.title("Group details")

if not auth_state.is_authenticated():
    st.warning("You need to be logged in to view group details.")
    st.page_link("pages/1_login.py", label="Log in", icon="🔑")
    st.stop()

# Lightweight UI-only navigation state, per the brief -- just which gid to
# show, set by a "View details" button on Search Groups / My Rides. Never
# used to store group data itself.
gid = st.session_state.get("selected_group_id")
if gid is None:
    st.info("No group selected. Open a group from Search Groups or My Rides.")
    col1, col2 = st.columns(2)
    with col1:
        st.page_link("pages/4_search_groups.py", label="Search rides", icon="🔎")
    with col2:
        st.page_link("pages/6_my_rides.py", label="My rides", icon="🧾")
    st.stop()

notice = st.session_state.pop("group_details_notice", None)
if notice:
    st.success(notice)

try:
    result = api_client.get(f"/groups/{gid}", auth=True)
except api_client.SessionExpiredError as exc:
    st.error(exc.message)
    st.page_link("pages/1_login.py", label="Log in again", icon="🔑")
    st.stop()
except api_client.ApiError as exc:
    # 404 "group not found" (nonexistent/invalid gid) renders cleanly here --
    # the backend's own message, nothing invented.
    st.error(exc.message)
    st.page_link("pages/4_search_groups.py", label="Back to Search rides", icon="🔎")
    st.stop()

group = result.get("group", {})
current_user = auth_state.get_current_user() or {}
current_uid = current_user.get("uid")

with st.container(border=True):
    render_group_summary(group, current_uid=current_uid)

st.divider()

# Eligibility is read ENTIRELY from backend-returned fields -- is_member,
# created_by vs the logged-in uid, and seats_left. No FEMALE_ONLY/gender
# check, no "group full" duplicate math: those rules stay in the backend,
# and if a click is rejected anyway (e.g. a FEMALE_ONLY group), the
# backend's own error message is shown exactly as it comes back.
is_member = bool(group.get("is_member"))
is_creator = current_uid is not None and group.get("created_by") == current_uid
seats_left = group.get("seats_left")
has_seats = seats_left is None or seats_left > 0

col_join, col_leave, col_delete = st.columns(3)

with col_join:
    if not is_member and not is_creator and has_seats:
        if st.button("Join this group"):
            try:
                api_client.post("/join-group", json_body={"gid": gid}, auth=True)
            except api_client.SessionExpiredError as exc:
                st.error(exc.message)
            except api_client.ApiError as exc:
                # e.g. "female-only group", "group full", "already a member"
                st.error(exc.message)
            else:
                st.session_state["group_details_notice"] = "Joined this group."
                st.rerun()

with col_leave:
    if is_member and not is_creator:
        if st.button("Leave this group"):
            try:
                api_client.post("/leave-group", json_body={"gid": gid}, auth=True)
            except api_client.SessionExpiredError as exc:
                st.error(exc.message)
            except api_client.ApiError as exc:
                st.error(exc.message)
            else:
                st.session_state["group_details_notice"] = "You left this group."
                st.rerun()

with col_delete:
    if is_creator:
        confirm = st.checkbox(
            "Yes, permanently delete this group", key=f"confirm_delete_{gid}"
        )
        if st.button("Delete group", disabled=not confirm, type="primary"):
            try:
                api_client.delete(f"/groups/{gid}", auth=True)
            except api_client.SessionExpiredError as exc:
                st.error(exc.message)
            except api_client.ApiError as exc:
                # e.g. "only creator can delete" -- shown as-is, never
                # swallowed.
                st.error(exc.message)
            else:
                st.session_state.pop("selected_group_id", None)
                st.session_state["search_groups_notice"] = "Group deleted."
                st.switch_page("pages/4_search_groups.py")
