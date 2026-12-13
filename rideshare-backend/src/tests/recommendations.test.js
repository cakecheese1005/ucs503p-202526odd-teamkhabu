// src/tests/recommendations.test.js
//
// Phase 7.7 (Section 4): basic recommendation request/response contract.
// Requires BOTH the Node backend AND algo_service.py (the Python
// recommendation service) to be running -- see helpers.js.
//
// Deliberately does not assert on exact scores/ordering (recommendation
// weighting is explicitly out of scope for this phase -- "do not change
// recommendation weights, filtering, graph logic... unless a newly
// discovered, reproducible defect makes a change necessary"); this only
// proves the endpoint responds correctly and the documented fields are
// present when there IS at least one result, same tolerant-of-empty-state
// approach the prior (uncommitted) Phase 7.6 regression script used.
import { test } from "node:test";
import assert from "node:assert/strict";
import { api, registerFreshUser } from "./helpers.js";

test("recommendation request succeeds and, when non-empty, has the documented response fields", async () => {
  const creator = await registerFreshUser();
  const created = await api("POST", "/create-trip", {
    body: { start: "Patiala", dest: "Delhi", capacity: 4 },
    token: creator.accessToken,
  });
  assert.equal(created.status, 200);

  const seeker = await registerFreshUser();
  const rec = await api("POST", "/recommendations", {
    body: { start: "Patiala", dest: "Delhi", top_n: 10 },
    token: seeker.accessToken,
  });

  assert.equal(rec.status, 200);
  assert.ok(rec.body.ok);
  assert.ok(Array.isArray(rec.body.recommendations));

  if (rec.body.recommendations.length > 0) {
    const first = rec.body.recommendations[0];
    for (const field of ["gid", "score", "seats_left", "route", "mutuals", "score_breakdown"]) {
      assert.ok(field in first, `recommendation entries must include "${field}"`);
    }
  }
});
