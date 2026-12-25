// Ride lifecycle, plus the concurrency invariant: many simultaneous join
// requests must never push a group past capacity (enforced by
// SELECT ... FOR UPDATE in group.service.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { api, registerFreshUser } from "./helpers.js";

test("create trip -> search -> join -> details -> leave -> delete -> 404 after delete -> my-rides", async () => {
  const creator = await registerFreshUser();
  const joiner = await registerFreshUser();

  const created = await api("POST", "/create-trip", {
    body: { start: "Patiala", dest: "Delhi", capacity: 4 },
    token: creator.accessToken,
  });
  assert.equal(created.status, 200);
  const gid = created.body.gid;
  assert.ok(gid);

  const search = await api("POST", "/search-groups", { body: { start: "Patiala", dest: "Delhi" } });
  assert.equal(search.status, 200);
  assert.ok(search.body.groups.some((g) => g.gid === gid), "the newly created trip must be findable by search");

  const join = await api("POST", "/join-group", { body: { gid }, token: joiner.accessToken });
  assert.equal(join.status, 200);
  assert.equal(join.body.group.is_member, true);

  const details = await api("GET", `/groups/${gid}`, { token: joiner.accessToken });
  assert.equal(details.status, 200);
  assert.equal(details.body.group.gid, gid);

  const leave = await api("POST", "/leave-group", { body: { gid }, token: joiner.accessToken });
  assert.equal(leave.status, 200);
  assert.equal(leave.body.left, true);

  const del = await api("DELETE", `/groups/${gid}`, { token: creator.accessToken });
  assert.equal(del.status, 200);
  assert.equal(del.body.deleted, true);

  const afterDelete = await api("GET", `/groups/${gid}`, { token: creator.accessToken });
  assert.equal(afterDelete.status, 404, "a deleted group must 404 on subsequent lookups");

  const myRides = await api("GET", "/my-rides", { token: creator.accessToken });
  assert.equal(myRides.status, 200);
  assert.ok("created" in myRides.body && "joined" in myRides.body);
});

test("concurrency invariant: capacity is never exceeded when more users race to join than there are seats", async () => {
  // The creator is auto-joined, so CAPACITY includes their seat.
  const CAPACITY = 4;
  const SEATS_FOR_JOINERS = CAPACITY - 1;
  const JOINER_COUNT = 6; // deliberately more than the remaining seats

  const creator = await registerFreshUser();
  const created = await api("POST", "/create-trip", {
    body: { start: "Patiala", dest: "Chandigarh", capacity: CAPACITY },
    token: creator.accessToken,
  });
  assert.equal(created.status, 200);
  const gid = created.body.gid;

  const joiners = [];
  for (let i = 0; i < JOINER_COUNT; i++) {
    joiners.push(await registerFreshUser());
  }

  // Fire every join-group request at the same instant, for the SAME
  // group, from JOINER_COUNT distinct users -- this is the race the row
  // lock + in-transaction capacity check exists to close.
  const results = await Promise.all(
    joiners.map((j) => api("POST", "/join-group", { body: { gid }, token: j.accessToken }))
  );

  const succeeded = results.filter((r) => r.status === 200 && r.body?.group?.is_member === true);
  const rejected = results.filter((r) => r.status === 400 && r.body?.error === "group full");

  assert.equal(succeeded.length, SEATS_FOR_JOINERS, `exactly ${SEATS_FOR_JOINERS} joins must succeed, no overbooking`);
  assert.equal(
    rejected.length,
    JOINER_COUNT - SEATS_FOR_JOINERS,
    "every join past the remaining capacity must be rejected (400 'group full')"
  );

  // Confirm the PERSISTED state agrees with the race outcome -- not just
  // the HTTP responses, in case of a bug that returns one thing but
  // writes another.
  const finalDetails = await api("GET", `/groups/${gid}`, { token: creator.accessToken });
  assert.equal(finalDetails.status, 200);
  assert.equal(finalDetails.body.group.seats_left, 0, "a full group must report 0 seats left");
  assert.equal(finalDetails.body.group.members.length, CAPACITY, "persisted member count (including the auto-joined creator) must equal capacity exactly, never more");
});
