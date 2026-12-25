// Recommendation request/response contract (needs the recommender running).
// Doesn't assert exact scores or ordering.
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
