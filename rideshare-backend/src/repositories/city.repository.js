// src/repositories/city.repository.js
//
// The single place that reads cities/cities_only.csv and holds the in-memory
// city set. Loaded ONCE at module import (ES modules are singletons, so every
// importer shares this same loaded Set — not re-read per request).
//
// Same parsing rules as the old server.js IIFE: split on newlines, trim,
// drop blanks, drop a header row if the first line looks like one, store
// lowercase. No CSV-column parsing (single-column file, one name per line) —
// preserved as-is, not "fixed", since the legacy file never had multiple
// columns to worry about.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
// src/repositories -> project root -> cities/cities_only.csv
const CSV_PATH = path.resolve(__dirname, "..", "..", "cities", "cities_only.csv");

// Set iteration order = insertion order in JS, i.e. CSV file order. This
// matters: listSorted() explicitly sorts for GET /cities, but search()
// deliberately does NOT, to match the legacy /cities/search behavior.
const CITY_SET = new Set();

(function loadCityList() {
  try {
    const raw = fs.readFileSync(CSV_PATH, "utf-8");
    const lines = raw.split("\n").map((s) => s.trim()).filter(Boolean);
    if (lines[0] && /city/i.test(lines[0])) lines.shift(); // drop header if present
    lines.forEach((c) => CITY_SET.add(c.toLowerCase()));
    console.log("✅ Loaded cities:", CITY_SET.size);
  } catch (e) {
    console.warn("⚠️ City CSV not found. City validation disabled.", e.message);
  }
})();

export function has(lowerName) {
  return CITY_SET.has(lowerName);
}

export function size() {
  return CITY_SET.size;
}

// Alphabetical, for GET /cities.
export function listSorted() {
  return Array.from(CITY_SET).sort();
}

// NOT sorted — CSV/Set insertion order, for GET /cities/search. Matches the
// legacy `Array.from(CITY_SET).filter(...)`, which never re-sorts before
// slicing to the first 20 matches.
export function search(lowerQuery) {
  return Array.from(CITY_SET).filter((c) => c.includes(lowerQuery));
}
