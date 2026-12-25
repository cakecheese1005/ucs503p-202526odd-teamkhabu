// Shared HTTP client and fixtures for the integration tests.
// Tests hit a running backend over HTTP (TEST_BASE_URL, default
// http://localhost:4000). Every test user is randomly generated per run.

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
    name: `Test User ${unique}`,
    rollNo: `TEST${unique}`,
    email: `test_${unique}@thapar.edu`,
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
