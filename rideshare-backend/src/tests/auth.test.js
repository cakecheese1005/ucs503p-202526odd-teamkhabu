// src/tests/auth.test.js
//
// Phase 7.7 (Section 4): auth lifecycle basics (register, login via
// registration's own issued tokens, authenticated requests, refresh-token
// rotation) plus the Phase 7.7 Section 2B security fix: logout now
// revokes every session belonging to the authenticated caller, derived
// from the verified ACCESS token's uid -- never from the refresh token
// value in the request body. These scenarios were previously only ever
// run manually/ad hoc against the live server during this phase's own
// investigation; this file is what makes them permanent and committed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { api, registerFreshUser } from "./helpers.js";

test("register + authenticated request work", async () => {
  const user = await registerFreshUser();
  assert.ok(user.accessToken);
  const me = await api("GET", "/connections/me", { token: user.accessToken });
  assert.equal(me.status, 200);
  assert.ok(me.body.ok);
});

test("an unauthenticated request to a protected route is rejected", async () => {
  const res = await api("GET", "/connections/me", {});
  assert.equal(res.status, 401);
});

test("refresh rotation: the old refresh token is rejected after one use, the new one works", async () => {
  const user = await registerFreshUser();

  const r1 = await api("POST", "/token/refresh", { body: { refreshToken: user.refreshToken } });
  assert.equal(r1.status, 200);
  assert.ok(r1.body.accessToken);
  assert.ok(r1.body.accessToken !== user.accessToken, "refresh must issue a NEW access token");

  // The original (pre-rotation) refresh token must now be dead -- single use.
  const reuse = await api("POST", "/token/refresh", { body: { refreshToken: user.refreshToken } });
  assert.equal(reuse.status, 401, "a rotated-out refresh token must be rejected on replay");
});

test("Phase 7.7 (2B): logout with a STALE, already-rotated refresh token still revokes the caller's CURRENT session", async () => {
  const user = await registerFreshUser();

  // Rotate once: R1 (user.refreshToken) -> R2. R1 is now stale.
  const rotated = await api("POST", "/token/refresh", { body: { refreshToken: user.refreshToken } });
  assert.equal(rotated.status, 200);
  const r2 = rotated.body.refreshToken;
  assert.ok(r2, "the refresh response must include the newly rotated refresh token");

  // Reproduce the originally-reported bug scenario exactly: the client
  // still has the STALE R1 lying around and submits it to /logout, but
  // authenticates the call with a currently-valid access token.
  const logoutRes = await api("POST", "/logout", {
    body: { refreshToken: user.refreshToken }, // stale R1
    token: user.accessToken, // still a valid, unexpired access token
  });
  assert.equal(logoutRes.status, 200);
  assert.ok(logoutRes.body.ok);

  // Before the fix: findByToken(stale R1) found nothing, so logout
  // silently no-op'd and R2's session stayed fully valid -- the bug.
  // After the fix: logout revokes every session for this uid, so R2 must
  // be dead too, even though R2 itself was never presented to /logout.
  const r2AfterLogout = await api("POST", "/token/refresh", { body: { refreshToken: r2 } });
  assert.equal(r2AfterLogout.status, 401, "R2 must be revoked by a logout call that only presented stale R1");
});

test("Phase 7.7 (2B): logout NEVER revokes a different user's session, even if that user's token is placed in the request body", async () => {
  const userA = await registerFreshUser();
  const userB = await registerFreshUser();

  // userA authenticates with their OWN valid access token, but the
  // request body carries userB's refresh token (malicious or buggy
  // client). Revocation must be scoped to the token in the header only.
  const logoutRes = await api("POST", "/logout", {
    body: { refreshToken: userB.refreshToken },
    token: userA.accessToken,
  });
  assert.equal(logoutRes.status, 200);

  // userB's own session must be completely unaffected by userA's call.
  const bStillWorks = await api("POST", "/token/refresh", { body: { refreshToken: userB.refreshToken } });
  assert.equal(bStillWorks.status, 200, "user B's session must survive user A's logout call");
});

test("Phase 7.7 (2B): a normal (non-stale) logout still revokes the session as before", async () => {
  const user = await registerFreshUser();

  const logoutRes = await api("POST", "/logout", {
    body: { refreshToken: user.refreshToken },
    token: user.accessToken,
  });
  assert.equal(logoutRes.status, 200);

  const afterLogout = await api("POST", "/token/refresh", { body: { refreshToken: user.refreshToken } });
  assert.equal(afterLogout.status, 401, "the just-logged-out refresh token must no longer work");
});
