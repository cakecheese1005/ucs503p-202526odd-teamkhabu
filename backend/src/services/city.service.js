// src/services/city.service.js
//
// Cities feature: business rules, response assembly. No filesystem access —
// all data comes from city.repository.js.

import * as cityRepo from "../repositories/city.repository.js";

// Capitalize the first letter of every word. ("new delhi" -> "New Delhi")
function titleCase(c) {
  return c.replace(/\b\w/g, (m) => m.toUpperCase());
}

// GET /cities — full alphabetical list, title-cased. Never errors, even if
// the CSV failed to load (then it's just an empty list).
export function listCities() {
  return cityRepo.listSorted().map(titleCase);
}

// GET /cities/search?q= — substring match, max 20, in CSV order. Empty q -> [].
export function searchCities(rawQuery) {
  const q = String(rawQuery || "").trim().toLowerCase();
  if (!q) return [];
  return cityRepo.search(q).slice(0, 20).map(titleCase);
}
