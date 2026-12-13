# streamlit_app/cities.py
#
# Reusable city-loading helper. GET /cities is public (no auth) and the
# city list barely changes at runtime, so without caching, Streamlit would
# refetch the full list from Node on every single script rerun -- which
# happens on every widget interaction, not just page loads. st.cache_data
# memoizes the result (shared across the Streamlit process, not per-session)
# so the list is fetched once and reused everywhere a selector needs it.
#
# This is the ONLY place streamlit_app/ reads the city list -- no second
# city database/list is created here; every value returned is exactly what
# GET /cities returned (already Title Case, per the backend).

import streamlit as st

import api_client


@st.cache_data(ttl=300, show_spinner=False)
def load_cities():
    """Returns the backend's city list (list[str]), or [] if the backend
    call fails -- callers are expected to handle an empty list (e.g. show
    an error) rather than this raising, since a city selector failing to
    populate shouldn't crash the whole page."""
    try:
        result = api_client.get("/cities", auth=False)
    except api_client.ApiError:
        return []
    cities = result.get("cities")
    return cities if isinstance(cities, list) else []
