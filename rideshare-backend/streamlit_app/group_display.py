# streamlit_app/group_display.py
#
# Shared rendering for one group/ride object, used by both the Create Trip
# page (to show the group it just created) and the Search Groups page (to
# show each result). Every value shown here is read directly from the
# backend's response -- seats_left, is_member, mutual_count, members, etc.
# are never recomputed client-side; this file only formats what the
# backend already sent.

import streamlit as st


def _format_departure(departure_date):
    if not departure_date:
        return "No departure time set"
    return str(departure_date)


def _creator_label(group, created_by, current_uid):
    if current_uid is not None and created_by == current_uid:
        return "you"
    for m in group.get("members") or []:
        if m.get("uid") == created_by:
            return m.get("name") or f"user #{created_by}"
    return f"user #{created_by}"


def render_group_summary(group, current_uid=None):
    """Renders one group dict exactly as returned by the backend (from
    POST /create-trip, POST /search-groups, POST /join-group,
    POST /leave-group, GET /groups/:gid, or GET /my-rides).

    `current_uid` is optional (existing callers from Phase 7.2 omit it and
    keep working unchanged) -- when given, it's used only to label the
    creator as "you" and is never used to decide which fields to show;
    every field rendered below comes straight from `group` itself."""
    route = group.get("route") or [group.get("start"), group.get("dest")]
    route = [leg for leg in route if leg]
    if route:
        st.markdown(f"**Route:** {' → '.join(route)}")

    stops = group.get("stops")
    if stops:
        st.caption(f"Stops: {', '.join(stops)}")

    col1, col2, col3 = st.columns(3)
    with col1:
        st.metric("Seats left", group.get("seats_left", "—"))
    with col2:
        st.metric("Capacity", group.get("capacity", "—"))
    with col3:
        st.metric("Preference", group.get("preference", "ALL"))

    st.caption(f"Departure: {_format_departure(group.get('departure_date'))}")

    created_by = group.get("created_by")
    if created_by is not None:
        st.caption(f"Created by: {_creator_label(group, created_by, current_uid)}")

    if group.get("is_member"):
        st.success("You are a member of this group.")

    # mutual_friends (the list) and mutual_count both come straight from the
    # backend -- when the list is present, show names/degree; otherwise fall
    # back to just the count (e.g. a caller that didn't pass a viewer).
    mutual_friends = group.get("mutual_friends") or []
    mutual_count = group.get("mutual_count", len(mutual_friends))
    if mutual_friends:
        with st.expander(f"Mutual connections ({mutual_count})"):
            for m in mutual_friends:
                st.write(f"- {m.get('name', 'Unknown')} ({m.get('degree_label', '?')})")
    elif mutual_count:
        st.caption(f"Mutual connections among members: {mutual_count}")

    members = group.get("members") or []
    if members:
        with st.expander(f"Members ({len(members)})"):
            for m in members:
                name = m.get("name", "Unknown")
                year = m.get("year")
                line = f"- {name}"
                if year:
                    line += f" (Year {year})"
                st.write(line)

    st.caption(f"Group ID: {group.get('gid')}")
