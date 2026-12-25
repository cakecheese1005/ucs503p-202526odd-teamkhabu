// Reads data/cities.csv once at startup and keeps the city set in memory.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
// src/repositories -> backend root -> data/cities.csv
const CSV_PATH = path.resolve(__dirname, "..", "..", "data", "cities.csv");

// Set keeps CSV insertion order. listSorted() sorts for GET /cities;
// search() returns matches in CSV order.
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

// Unsorted (CSV order), for GET /cities/search.
export function search(lowerQuery) {
  return Array.from(CITY_SET).filter((c) => c.includes(lowerQuery));
}
