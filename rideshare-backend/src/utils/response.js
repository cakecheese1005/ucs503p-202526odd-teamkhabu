// src/utils/response.js
//
// Keeps the response shape the frontend already depends on:
//   success -> { ok: true, ...data }   (fields are FLAT, not nested under "data")
//   failure -> { ok: false, error: "message" }

export function ok(res, data = {}) {
  return res.status(200).json({ ok: true, ...data });
}

export function fail(res, statusCode, message) {
  return res.status(statusCode).json({ ok: false, error: message });
}
