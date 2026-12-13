# algo.py — recommender utilities
from algo_service import load_data
from datetime import datetime, timedelta, timezone
from dateutil import parser as dparser
import collections
import logging

logger = logging.getLogger(__name__)
logging.basicConfig(level="INFO")

def parse_dt(v):
    if v is None:
        return None
    if isinstance(v, datetime):
        if v.tzinfo is None:
            return v.replace(tzinfo=timezone.utc)
        return v
    try:
        dt = dparser.parse(str(v))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except Exception:
        return None

def stops_to_route(start, stops, dest):
    if not stops:
        return [s for s in (start, dest) if s]
    middle = [s.strip() for s in str(stops).split('|') if s and s.strip()]
    route = []
    if start:
        route.append(start)
    route.extend(middle)
    if dest:
        route.append(dest)
    return route

def build_graph(connections):
    g = {}
    for e in connections:
        a = e.get("uid_a")
        b = e.get("uid_b")
        if a is None or b is None:
            continue
        g.setdefault(a, set()).add(b)
        g.setdefault(b, set()).add(a)
    return g

def bfs_degrees(graph, source, max_depth=10):
    if source is None:
        return {}
    q = collections.deque([(source, 0)])
    seen = {source: 0}
    while q:
        u, d = q.popleft()
        if d >= max_depth:
            continue
        for v in graph.get(u, []):
            if v not in seen:
                seen[v] = d + 1
                q.append((v, d + 1))
    return seen

def build_users_maps(users_list):
    by_uid = {}
    by_roll = {}
    for u in users_list:
        uid = u.get("uid")
        if uid is not None:
            by_uid[uid] = u
        roll = u.get("roll_no")
        if roll:
            by_roll[roll] = u
    return by_uid, by_roll

def normalize_groups(groups_raw):
    out = []
    for g in groups_raw:
        g2 = dict(g)
        g2["route"] = stops_to_route(g.get("start"), g.get("stops"), g.get("dest"))
        g2["departure_dt"] = parse_dt(g.get("departure_date"))
        out.append(g2)
    return out

# ---------------------------------------------------------------------------
# Phase 5.1 additions below. Everything above this line is unchanged from
# Phase 5 / the original implementation.
# ---------------------------------------------------------------------------

# Route-similarity bonuses (Section 2 of the Phase 5.1 brief). Deterministic,
# city-name comparison only - no geocoding, no distance, no external APIs.
# Tiers:
#   exact       seeker_start == group.start AND seeker_dest == group.dest
#   partial     not exact, but same start OR same dest OR at least one
#               shared city between the seeker's requested route and the
#               group's route (start + stops + dest)
#   no_match    zero city overlap
#   unspecified seeker gave no start/dest at all - can't compare, so this
#               scoring dimension simply contributes 0 (not a penalty -
#               existing callers that don't pass route info still work)
ROUTE_EXACT_BONUS = 30
ROUTE_PARTIAL_BONUS = 15
ROUTE_NO_MATCH_BONUS = 0

def route_contribution(seeker_start, seeker_dest, seeker_stops, group_route):
    """Returns (tier: str, contribution: int). group_route is the group's
    own ["start", ...stops, "dest"] array, already built by stops_to_route().
    Inputs are expected to already be normalized city names (Node validates
    and normalizes them with the same city list Groups/Rides uses, via
    normalizeCityName/isValidCity) - this function only lowercases for a
    case-insensitive compare, it does not re-validate city names."""
    if not seeker_start and not seeker_dest:
        return ("unspecified", 0)

    group_route_lower = [c.lower() for c in (group_route or []) if c]
    if not group_route_lower:
        return ("no_match", ROUTE_NO_MATCH_BONUS)

    group_start = group_route_lower[0]
    group_dest = group_route_lower[-1]
    s_start = seeker_start.lower() if seeker_start else None
    s_dest = seeker_dest.lower() if seeker_dest else None

    if s_start and s_dest and s_start == group_start and s_dest == group_dest:
        return ("exact", ROUTE_EXACT_BONUS)

    seeker_route_set = set(
        filter(None, [s_start] + [s.lower() for s in (seeker_stops or [])] + [s_dest])
    )
    group_route_set = set(group_route_lower)

    same_endpoint = (s_start and s_start == group_start) or (s_dest and s_dest == group_dest)
    shared_city = bool(seeker_route_set & group_route_set)

    if same_endpoint or shared_city:
        return ("partial", ROUTE_PARTIAL_BONUS)

    return ("no_match", ROUTE_NO_MATCH_BONUS)


# Mutual-connection scoring (Section 3). Uses the existing BFS degrees
# computed by build_graph/bfs_degrees above - not the SQL recursive
# function, and not replacing the BFS itself. A group's contribution is
# based on its SINGLE closest mutual (minimum degree among its members),
# not the sum over every member, so a large group can't dominate the score
# just by having many members. Bounded well below the seat-availability
# term (which can reach ~10 x capacity) and comparable to the route term,
# per the brief's "must not dominate seat availability or route
# compatibility" requirement.
MUTUAL_DEGREE_1_BONUS = 15
MUTUAL_DEGREE_2_BONUS = 8
MUTUAL_DEGREE_3PLUS_BONUS = 3
MUTUAL_NONE_BONUS = 0

def mutual_contribution(mutuals):
    """mutuals: this group's [{"uid":..., "degree": int}, ...] list (already
    computed via BFS). Returns an int contribution."""
    if not mutuals:
        return MUTUAL_NONE_BONUS
    best_degree = min(m["degree"] for m in mutuals)
    if best_degree == 1:
        return MUTUAL_DEGREE_1_BONUS
    if best_degree == 2:
        return MUTUAL_DEGREE_2_BONUS
    return MUTUAL_DEGREE_3PLUS_BONUS


def is_candidate_eligible(group, seeker_uid, seeker_gender, member_uids, seats_left):
    """Section 5 pre-scoring filters. Returns (eligible: bool, reason: str
    or None). Applied BEFORE a group is scored at all - this is eligibility,
    not a scoring weight."""
    if seats_left <= 0:
        return False, "no_seats"
    if seeker_uid in member_uids:
        return False, "already_member"
    if group.get("created_by") == seeker_uid:
        # Covers the case where auto_join_creator was false at creation time,
        # so the creator wouldn't be caught by the already_member check above.
        return False, "own_group"
    pref = group.get("preference") or "ALL"
    if pref == "FEMALE_ONLY" and (seeker_gender or "").upper() != "F":
        # Mirrors the same compatibility rule already enforced by
        # /search-groups (male viewers never see FEMALE_ONLY groups) and by
        # /join-group's FOR UPDATE gate - not a new rule invented here.
        return False, "preference_incompatible"
    return True, None


def recommend_for_seeker_with_degrees(
    seeker_roll,
    desired_departure=None,
    top_n=10,
    max_degree=5,
    time_window_mins=60,
    seeker_start=None,
    seeker_dest=None,
    seeker_stops=None,
    data=None,
):
    # `data`, if given, lets a caller (algo_service.py's /predict, in
    # Phase 5.1) supply a pre-assembled dict instead of this function doing
    # its own full load_data() call every time. Falls back to the original
    # behavior - a fresh load_data() - when not given, so the __main__
    # block below and any other direct caller keep working unmodified.
    if data is None:
        data = load_data()
    users = data.get("users", [])
    groups = data.get("groups", [])
    group_members = data.get("group_members", {})
    connections = data.get("connections", [])

    users_by_uid, users_by_roll = build_users_maps(users)
    seeker = users_by_roll.get(seeker_roll)
    if not seeker:
        return []

    seeker_uid = seeker.get("uid")
    seeker_gender = seeker.get("gender")
    graph = build_graph(connections)
    degrees = bfs_degrees(graph, seeker_uid, max_depth=max_degree)
    groups_norm = normalize_groups(groups)
    now = datetime.now(timezone.utc)

    desired_dt = None
    if desired_departure:
        desired_dt = parse_dt(desired_departure)

    results = []
    for g in groups_norm:
        gid = g.get("gid")
        members = group_members.get(gid, [])
        member_uids = {m.get("uid") for m in members}
        seats_left = max(0, (g.get("capacity") or 0) - len(members))
        departure_dt = g.get("departure_dt")

        eligible, _reason = is_candidate_eligible(g, seeker_uid, seeker_gender, member_uids, seats_left)
        if not eligible:
            continue

        # Section 5.E: time-window filtering now happens before scoring,
        # not after (the original code scored every group, then filtered).
        if desired_dt:
            if not departure_dt:
                continue
            window_ms = time_window_mins * 60 * 1000
            if abs((departure_dt - desired_dt).total_seconds() * 1000) > window_ms:
                continue

        route = g.get("route")
        route_tier, route_score = route_contribution(seeker_start, seeker_dest, seeker_stops, route)

        mutuals = []
        for m in members:
            uid = m.get("uid")
            if uid == seeker_uid:
                continue
            deg = degrees.get(uid)
            if deg is not None and deg != 0:
                mutuals.append({"uid": uid, "degree": deg})
        mutuals.sort(key=lambda x: x["degree"])
        mutual_score = mutual_contribution(mutuals)

        seat_score = seats_left * 10

        departure_score = 0.0
        if desired_dt and departure_dt:
            delta_hours = abs((departure_dt - desired_dt).total_seconds()) / 3600.0
            departure_score = -min(delta_hours, 48) * 2.0
        elif departure_dt:
            delta_hours = abs((departure_dt - now).total_seconds()) / 3600.0
            departure_score = -min(delta_hours, 24) * 1.0

        # Section 4: preference compatibility is a binary eligibility gate
        # (see is_candidate_eligible above), not a scoring weight - a group
        # either can or cannot be joined by this seeker, which is not a
        # "more or less preferred" continuum. Every surviving candidate is
        # already compatible by construction, so this term is always 0.
        # Kept as an explicit, named field (rather than omitted) so the
        # score breakdown below stays fully itemized for Section 12's
        # manual-verification requirement.
        preference_score = 0

        score = seat_score + route_score + mutual_score + preference_score + departure_score

        for m in mutuals:
            u = users_by_uid.get(m["uid"])
            if u:
                m["roll_no"] = u.get("roll_no")
                m["name"] = u.get("name")

        results.append({
            "gid": gid,
            "score": score,
            "seats_left": seats_left,
            "departure_dt": departure_dt,
            "route": route,
            "route_match": route_tier,
            "mutuals": mutuals,
            "score_breakdown": {
                "seat_contribution": seat_score,
                "route_contribution": route_score,
                "mutual_contribution": mutual_score,
                "preference_contribution": preference_score,
                "departure_contribution": departure_score,
            },
        })

    def _sort_key(r):
        # Computed on the fly instead of stored on the dict (the original
        # code's departure_dt_sort field leaked into the API response -
        # Section 6). Never attached to `r`, so it can't leak.
        dep_sort = r["departure_dt"] or (datetime.max.replace(tzinfo=timezone.utc) - timedelta(days=3650))
        if desired_dt:
            return (-r["score"], -r["seats_left"], abs((dep_sort - desired_dt).total_seconds()))
        return (-r["score"], -r["seats_left"], dep_sort)

    results.sort(key=_sort_key)

    return results[:top_n]

if __name__ == "__main__":
    import json
    out = recommend_for_seeker_with_degrees("20CS1001", desired_departure="2025-11-10T09:30:00Z", top_n=5, time_window_mins=60)
    print(json.dumps(out, default=str, indent=2))
