// src/tests/helpers.js
//
// Phase 7.7 (Section 4): shared HTTP client + fixtures for the committed
// test suite. NOT a test file itself (no .test.js suffix, so Node's test
// runner does not try to execute it directly) -- imported by the actual
// *.test.js files.
//
// This suite talks to the REAL running backend over plain HTTP, the same
// contract any real client (including the Streamlit frontend) uses -- so
// these are integration tests, not unit tests. The Node backend must
// already be running (see package.json's "test" script / README) before
// `npm test`; recommendations.test.js additionally requires
// algo_service.py to be running.
//
// Never hardcodes a credential or token: every test user is a disposable,
// randomly-generated throwaway created fresh at run time via /register and
// never written to disk -- satisfies "never commit credentials, live
// tokens, database dumps, or test artifacts."

import crypto from "node:crypto";

export const BASE_URL = process.env.TEST_BASE_URL || "http://localhost:4000";

export async function api(method, path, { body, token } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    // non-JSON body (shouldn't happen against this API) -- leave json null
  }
  return { status: res.status, body: json };
}

// Creates one brand-new, disposable user via a real /register call and
// returns their issued tokens. Every field is randomly generated per call
// -- no fixture is ever reused across test runs or committed anywhere.
export async function registerFreshUser(overrides = {}) {
  const unique = crypto.randomBytes(6).toString("hex");
  const payload = {
    name: `P77 Tester ${unique}`,
    rollNo: `P77${unique}`,
    email: `p77_${unique}@thapar.edu`,
    password: "TestPass123!",
    ...overrides,
  };
  const { status, body } = await api("POST", "/register", { body: payload });
  if (status !== 200 || !body?.ok) {
    throw new Error(`registerFreshUser failed: ${status} ${JSON.stringify(body)}`);
  }
  return {
    uid: body.user.uid,
    email: payload.email,
    password: payload.password,
    accessToken: body.accessToken,
    refreshToken: body.refreshToken,
  };
}
