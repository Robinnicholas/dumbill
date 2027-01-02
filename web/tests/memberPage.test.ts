// What the top of a member's page is given, by who is looking and who the member is.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Payload } from "payload";
import { last30Days, markOf } from "../src/admin/members/attendance.ts";
import { loadMember } from "../src/admin/members/loadMember.ts";
import { changeSinceFirst, readingsOf } from "../src/admin/members/measurements.ts";
import { addDays } from "../src/lib/dates.ts";
import { indiaDay } from "../src/lib/india.ts";
import { type Fixture, ROLES, seedGym } from "./fixtures.ts";
import { requestAs, resetDatabase, shutdown } from "./helpers.ts";

let payload: Payload;
let a: Fixture;
let b: Fixture;

before(async () => {
  payload = await resetDatabase();
  a = await seedGym(payload, "alpha");
  b = await seedGym(payload, "bravo");
});

after(shutdown);

async function pageFor(role: (typeof ROLES)[number], memberId: string) {
  const user = a.gym.users[role];
  return loadMember(await requestAs(user), user, memberId);
}

describe("measurements on the member's page", () => {
  it("are loaded for the owner, manager and trainer, and never for the front desk", async () => {
    for (const role of ROLES) {
      const weights = (await pageFor(role, a.adult))?.measurements.map(({ weightKg }) => weightKg);
      assert.deepEqual(weights, role === "frontdesk" ? [] : [71], role);
    }
  });

  it("are left out once a member is marked as under 18, also those from before", async () => {
    await payload.update({ collection: "members", id: a.adult, data: { under18: true }, overrideAccess: true });
    try {
      for (const role of ROLES) assert.deepEqual((await pageFor(role, a.adult))?.measurements, [], role);
    } finally {
      await payload.update({ collection: "members", id: a.adult, data: { under18: false }, overrideAccess: true });
    }
  });

  it("are not given for a member of another gym", async () => {
    for (const role of ROLES) assert.equal(await pageFor(role, b.adult), null, role);
  });
});

describe("the change since the first measurement", () => {
  const taken = [
    { day: "2026-05-12", weightKg: 88.6, waistCm: null },
    { day: "2026-08-01", weightKg: 84.3, waistCm: 96 },
    { day: "2026-12-24", weightKg: 80.1, waistCm: null },
  ];

  it("compares the latest with the first reading of the same measure", () => {
    assert.equal(changeSinceFirst(readingsOf(taken, "weightKg")), -8.5);
  });

  it("is nothing when there is only one reading", () => {
    assert.equal(changeSinceFirst(readingsOf(taken, "waistCm")), null);
  });
});

describe("attendance of a member under 18", () => {
  it("has visits, and no missed or planned days", async () => {
    const page = await pageFor("owner", a.minor);
    assert.ok(page);
    const today = indiaDay();
    const covers = [{ startsOn: addDays(today, -60), endsOn: addDays(today, 30) }];
    const member = { ...page.member, visits: [addDays(today, -3)] };
    const marks = new Set(Array.from({ length: 28 }, (_, i) => markOf(member, covers, addDays(today, -i - 1), today)));
    assert.deepEqual(marks, new Set(["away", "came"]));
    assert.equal(last30Days(member, covers, today).visits, 1);
    const adult = { ...member, under18: false };
    assert.ok(Array.from({ length: 7 }, (_, i) => markOf(adult, covers, addDays(today, -i - 10), today)).includes("missed"), "an adult misses planned days");
  });
});
