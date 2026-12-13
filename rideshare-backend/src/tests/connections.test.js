// src/tests/connections.test.js
//
// Phase 7.7 (Section 4): connections basics (add / list / suggested).
import { test } from "node:test";
import assert from "node:assert/strict";
import { api, registerFreshUser } from "./helpers.js";

test("add connection -> appears in my connections -> suggested connections responds", async () => {
  const userA = await registerFreshUser();
  const userB = await registerFreshUser();

  const add = await api("POST", "/connections", {
    body: { other_uid: userB.uid },
    token: userA.accessToken,
  });
  assert.equal(add.status, 200);
  assert.equal(add.body.created, true);

  const mine = await api("GET", "/connections/me", { token: userA.accessToken });
  assert.equal(mine.status, 200);
  assert.ok(mine.body.connections.some((c) => c.uid === userB.uid));

  const suggested = await api("GET", "/connections/suggested", { token: userA.accessToken });
  assert.equal(suggested.status, 200);
  assert.ok("suggested" in suggested.body);
});

test("adding the same connection twice is idempotent (created:false the second time)", async () => {
  const userA = await registerFreshUser();
  const userB = await registerFreshUser();

  const first = await api("POST", "/connections", { body: { other_uid: userB.uid }, token: userA.accessToken });
  assert.equal(first.body.created, true);

  const second = await api("POST", "/connections", { body: { other_uid: userB.uid }, token: userA.accessToken });
  assert.equal(second.status, 200);
  assert.equal(second.body.created, false);
});
