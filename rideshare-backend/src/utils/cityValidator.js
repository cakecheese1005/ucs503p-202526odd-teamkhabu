// src/utils/cityValidator.js
//
// Groups/Rides' city-validation integration point. This is the exact same
// function group.service.js has imported since Phase 2 — unchanged import
// path, unchanged signature, unchanged behavior. What changed internally:
// Phase 2 had this file run its own independent CSV load (duplicating the
// legacy IIFE) because the Cities feature didn't exist as a module yet.
// Phase 4 removes that duplication: the CSV is now read exactly once, by
// city.repository.js, and this file just asks it questions.
//
// This stays a plain utility (not a service) deliberately: making it import
// city.service.js would be a utils-depending-upward-on-a-service inversion
// for no benefit, since the two don't actually share any logic beyond "does
// this city exist" — city.service.js's job (listing/searching/title-casing
// for the Cities endpoints) is unrelated to the validation decision here
// (empty-list fallback, DEV_ALLOW_UNKNOWN_CITIES override). Both this file
// and city.service.js sit as siblings on top of city.repository.js, so
// there's no service-to-service coupling and no circular dependency.

import { DEV_ALLOW_UNKNOWN_CITIES } from "../config/env.js";
import * as cityRepo from "../repositories/city.repository.js";

export function isValidCity(c) {
  if (!c) return false;
  if (cityRepo.size() === 0) return true; // fallback if CSV missing
  return cityRepo.has(String(c).toLowerCase()) || DEV_ALLOW_UNKNOWN_CITIES;
}

export function citySetSize() {
  return cityRepo.size();
}
