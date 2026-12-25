// src/validators/group.validator.js
//
// Pure, synchronous request-shape helpers. Rules that need a DB read
// (FEMALE_ONLY gender gate) or business state (the Patiala rule) live in
// group.service.js.

import { badRequest } from "../utils/errors.js";
import { safeInt, normalizeCityName, isPgInt } from "../utils/helpers.js";

export function isValidPreference(pref) {
  const p = String(pref || "").toUpperCase();
  return ["ALL", "FEMALE_ONLY"].includes(p);
}

// First check in /create-trip.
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
// start/dest. Never throws — bad stop entries are silently filtered.
// `isValidCity` is injected so this file doesn't depend on the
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

// Defaults/parsing for create-trip. Capacity and preference bounds are
// checked later in the service; a malformed `departure` throws here.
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

// Validates :gid (rejects out-of-int4-range values as 400).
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

// Never throws: unparseable or missing search fields are treated as absent.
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
