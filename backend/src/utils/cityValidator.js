// City validation used by group.service.js, backed by city.repository.js.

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
