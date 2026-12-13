// src/validators/group.validator.js
//
// Pure, synchronous request-shape helpers moved from server.js. Business
// rules that need a DB read (FEMALE_ONLY gender gate) or depend on other
// business state (the Patiala rule) stay in group.service.js — see the note
// at the top of createTrip() there for why they aren't all run up front.

import { badRequest } from "../utils/errors.js";
import { safeInt, normalizeCityName, isPgInt } from "../utils/helpers.js";

// Same accepted set as the old validatePreference().
export function isValidPreference(pref) {
  const p = String(pref || "").toUpperCase();
  return ["ALL", "FEMALE_ONLY"].includes(p);
}

// First gate in the old /create-trip handler.
export function requireCreateTripFields(body, creatorUid) {
  const raw = body || {};
  const startNorm = normalizeCityName(raw.start);
  const destNorm = normalizeCityName(raw.dest);
  if (!creatorUid || !startNorm || !destNorm) {
    throw badRequest("authenticated user, start and dest required");
  }
  return { startNorm, destNorm };
}

// Stops: accepts an array or a comma-separated string, normalizes each,
// drops anything that isn't a recognized city, de-dupes, and excludes
// start/dest. Never throws — bad stop entries are silently filtered, exactly
// as before. `isValidCity` is injected so this file doesn't depend on the
// cities utility directly (kept decoupled; the service wires it in).
export function sanitizeStops(rawStops, startNorm, destNorm, isValidCity) {
  const sLower = startNorm.toLowerCase();
  const dLower = destNorm.toLowerCase();
  const seen = new Set();
  const list = Array.isArray(rawStops)
    ? rawStops
    : typeof rawStops === "string"
    ? rawStops.split(",")
    : [];
  const cleaned = list
    .map(normalizeCityName)
    .filter((x) => x && isValidCity(x))
    .filter((x) => {
      const v = x.toLowerCase();
      if (v === sLower || v === dLower) return false;
      if (seen.has(v)) return false;
      seen.add(v);
      return true;
    });
  return cleaned.length ? cleaned.join("|") : null;
}

// Pure defaulting/parsing — capacity/preference bounds are still checked
// later, by the service, in the exact legacy position in the sequence
// (unchanged from before Phase 6).
//
// Phase 6 (Section E) exception: `departure` now DOES throw on a malformed
// value, where the old code (and legacy server.js, identically — verified:
// `const departure = raw.departure || null;`, no validation, same in both)
// passed whatever string the client sent straight through to the INSERT.
// `groups.departure_date` is TIMESTAMP WITH TIME ZONE, so Postgres itself
// rejected a non-date string — an unhandled driver error caught by
// createTrip's generic tx-error handler and turned into a 500 "could not
// create group". VERIFIED live: departure: "not-a-real-date" produced that
// 500 before this fix. A malformed date is ordinary bad client input, so it
// now gets the 400 it should have gotten all along, raised at this same
// step in the sequence (step 7-10) — before the preference/FEMALE_ONLY/
// capacity checks that follow it, same relative order as before.
export function parseCreateTripOptionals(body) {
  const raw = body || {};
  let departure = null;
  if (raw.departure) {
    const d = new Date(raw.departure);
    if (isNaN(d.getTime())) throw badRequest("invalid departure date");
    departure = raw.departure;
  }
  return {
    capacity: safeInt(raw.capacity, 4),
    preference: raw.preference ? String(raw.preference).toUpperCase() : "ALL",
    departure,
    autoJoinCreator: raw.auto_join_creator === false ? false : true,
  };
}

// Used by GET/DELETE /groups/:gid — gid comes from req.params.
// Phase 6 (Section E): isPgInt() rejects out-of-int4-range values (e.g.
// gid=99999999999999) as an ordinary 400 instead of letting them reach a
// parameterized query and crash it into a Postgres "value out of range"
// error (generic 500). Same reasoning as connection.validator.js's
// parseOtherUid.
export function parseGidParam(rawGid) {
  const gid = safeInt(rawGid, null);
  if (!gid || !isPgInt(gid)) throw badRequest("invalid gid");
  return gid;
}

// Used by POST /join-group and /leave-group — gid comes from req.body.
export function parseGidFromBody(body) {
  const gid = safeInt(body?.gid, null);
  if (!gid || !isPgInt(gid)) throw badRequest("invalid gid");
  return gid;
}

// /search-groups never 400s on bad input in the old code — it just treats
// unparseable/missing fields as absent. Preserved: this never throws.
export function parseSearchQuery(body, normalizeCity) {
  const {
    start: startTermRaw,
    dest: destTermRaw,
    preference,
    max_size,
    departure,
    scope: scopeRaw,
    time_window_mins,
  } = body || {};

  const startTerm = startTermRaw ? normalizeCity(startTermRaw) : null;
  const destTerm = destTermRaw ? normalizeCity(destTermRaw) : null;

  let desiredDeparture = null;
  if (departure) {
    const d = new Date(departure);
    if (!isNaN(d.getTime())) desiredDeparture = d;
  }

  const scope = String(scopeRaw || "").toLowerCase();
  const clientWin = parseInt(time_window_mins, 10);
  const windowMins = Number.isFinite(clientWin) && clientWin > 0 ? clientWin : 60;

  const pref = preference ? String(preference).toUpperCase() : null;
  const minCapacity = safeInt(max_size, null);

  return { startTerm, destTerm, desiredDeparture, scope, windowMins, pref, minCapacity };
}
