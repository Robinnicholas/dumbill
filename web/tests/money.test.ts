// Trainers see no money anywhere. Each way of asking is tried by a trainer, who must learn
// nothing, and by the front desk, whose answer proves that there was something to learn.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { loadMember } from "../src/admin/members/loadMember.ts";
import { loadGymToday } from "../src/admin/data.ts";
import { addDays } from "../src/lib/dates.ts";
import { indiaDay } from "../src/lib/india.ts";
import * as actions from "../src/server/actions.ts";
import { type Fixture, joinOne, newRecord, ROLES, seedGym } from "./fixtures.ts";
import { call, contextAs, getTestPayload, graphql, requestAs, resetDatabase, shutdown, sql, tokenOf } from "./helpers.ts";

/** What the fixture's adult owes: 1,500 less 500 paid. Nothing else in the gym is this number. */
const OWED = 1000;

let f: Fixture;
let trainer: string;
let desk: string;
let owner: string;
let duesLog: string;

const query = (params: Record<string, string>) => `?${new URLSearchParams(params)}`;

before(async () => {
  const payload = await resetDatabase();
  f = await seedGym(payload, "alpha");
  trainer = await tokenOf(f.gym.users.trainer);
  desk = await tokenOf(f.gym.users.frontdesk);
  owner = await tokenOf(f.gym.users.owner);
  await actions.logContact(await contextAs(f.gym.users.frontdesk), { memberId: f.adult, kind: "dues", channel: "message" });
  const [row] = await sql<{ id: string }>("select id from contacts where kind = 'dues'");
  duesLog = row.id;
});

after(shutdown);

describe("what a member owes", () => {
  // Every route that returns a member, or a record with a member inside it.
  const READS: [what: string, path: () => string][] = [
    ["the list", () => "/api/members?limit=0"],
    ["one member", () => `/api/members/${f.adult}?depth=3`],
    ["asked for by name", () => `/api/members/${f.adult}${query({ "select[dueAmount]": "true", "select[name]": "true", overrideAccess: "true" })}`],
    ["inside a check-in", () => "/api/attendance?limit=0&depth=3"],
    ["inside a check-in, asked for by name", () => `/api/attendance${query({ depth: "2", "populate[members][dueAmount]": "true" })}`],
    ["inside a task", () => "/api/tasks?limit=0&depth=3"],
    ["inside a follow-up", () => "/api/contacts?limit=0&depth=3"],
    ["inside a pause", () => "/api/pauses?limit=0&depth=3"],
  ];
  for (const [what, path] of READS) {
    it(`${what}: the front desk sees it, a trainer does not`, async () => {
      const allowed = await call("GET", path(), { token: desk });
      assert.match(allowed.text, /"dueAmount":1000/, allowed.text);
      const refused = await call("GET", path(), { token: trainer });
      assert.equal(refused.status, 200, refused.text);
      assert.doesNotMatch(refused.text, /dueAmount/);
    });
  }

  it("through GraphQL", async () => {
    const text = `{ Member(id: "${f.adult}") { id dueAmount } Tasks { docs { member { dueAmount } } } }`;
    const allowed = await graphql(text, desk);
    assert.deepEqual(allowed.body.data?.Member, { id: f.adult, dueAmount: OWED });
    const refused = await graphql(text, trainer);
    assert.deepEqual(refused.body.data?.Member, { id: f.adult, dueAmount: null });
    assert.doesNotMatch(refused.text, /"dueAmount":(?!null)/);
  });

  // The value is hidden, but a filter or an order on it would still say who owes, and how much.
  const QUESTIONS: string[] = [
    `/api/members${query({ "where[dueAmount][greater_than]": "0" })}`,
    `/api/members/count${query({ "where[dueAmount][equals]": "1000" })}`,
    `/api/members${query({ "where[or][0][and][0][dueAmount][greater_than]": "0" })}`,
    `/api/members${query({ sort: "-dueAmount" })}`,
    `/api/members${query({ sort: "name,dueAmount" })}`,
    `/api/tasks${query({ "where[member.dueAmount][greater_than]": "0" })}`,
    `/api/attendance/count${query({ "where[member.dueAmount][greater_than]": "0" })}`,
    `/api/contacts${query({ sort: "member.dueAmount" })}`,
  ];
  for (const path of QUESTIONS) {
    it(`cannot be worked out with ${decodeURIComponent(path)}`, async () => {
      const allowed = await call("GET", path, { token: desk });
      assert.equal(allowed.status, 200, allowed.text);
      assert.ok(allowed.body.totalDocs! > 0, "the front desk gets an answer");
      const refused = await call("GET", path, { token: trainer });
      assert.equal(refused.status, 400, refused.text);
      assert.match(refused.text, /cannot be queried: dueAmount/);
    });
  }

  it("cannot be worked out through GraphQL", async () => {
    for (const text of [
      "{ found: Members(where: { dueAmount: { greater_than: 0 } }) { totalDocs } }",
      "{ found: countMembers(where: { dueAmount: { greater_than: 0 } }) { totalDocs } }",
      '{ found: Members(sort: "-dueAmount") { totalDocs } }',
    ]) {
      assert.ok(((await graphql(text, desk)).body.data?.found as { totalDocs: number }).totalDocs > 0, text);
      assert.equal((await graphql(text, trainer)).body.data?.found, null, text);
    }
  });

  it("is in the check-in reply for the front desk, and is 0 there for a trainer", async () => {
    const [first, second] = [await joinOne(f, "debtor one"), await joinOne(f, "debtor two")];
    const checkIn = async (token: string, memberId: string) => (await call("POST", "/api/gym/check-in", { token, body: { memberId } })).body;
    assert.deepEqual(await checkIn(desk, first), { already: false, expired: false, dueAmount: OWED, resumed: false });
    assert.deepEqual(await checkIn(trainer, second), { already: false, expired: false, dueAmount: 0, resumed: false });
    // The member really does owe it, and the second press of the button says no more than the first.
    assert.deepEqual(await checkIn(trainer, second), { already: true, expired: false, dueAmount: 0, resumed: false });
    assert.deepEqual(await checkIn(desk, second), { already: true, expired: false, dueAmount: OWED, resumed: false });
  });
});

describe("follow-ups about money", () => {
  it("are left out of a trainer's list, and only those", async () => {
    const all = await call("GET", "/api/contacts?limit=0&depth=0", { token: desk });
    const seen = await call("GET", "/api/contacts?limit=0&depth=0", { token: trainer });
    const kinds = (docs: Record<string, unknown>[] = []) => docs.map((doc) => doc.kind).sort();
    assert.deepEqual(kinds(all.body.docs), ["call", "dues"]);
    assert.deepEqual(kinds(seen.body.docs), ["call"]);
    assert.equal(seen.body.totalDocs, 1);
  });

  it("do not exist for a trainer who knows the id", async () => {
    assert.equal((await call("GET", `/api/contacts/${duesLog}`, { token: desk })).body.kind, "dues");
    const refused = await call("GET", `/api/contacts/${duesLog}`, { token: trainer });
    assert.equal(refused.status, 404, refused.text);
  });

  it("cannot be found with a filter", async () => {
    const filters: Record<string, string>[] = [
      { "where[kind][equals]": "dues" },
      { "where[kind][in]": "dues" },
      { "where[id][equals]": duesLog },
      { "where[or][0][kind][equals]": "dues", "where[or][1][kind][equals]": "dues" },
      { "where[and][0][or][0][kind][equals]": "dues" },
      { "where[kind][equals]": "dues", overrideAccess: "true" },
    ];
    for (const filter of filters) {
      for (const path of ["/api/contacts", "/api/contacts/count"]) {
        const label = `${path} ${JSON.stringify(filter)}`;
        assert.equal((await call("GET", `${path}${query(filter)}`, { token: desk })).body.totalDocs, 1, label);
        assert.equal((await call("GET", `${path}${query(filter)}`, { token: trainer })).body.totalDocs, 0, label);
      }
    }
  });

  it("are not in GraphQL either", async () => {
    const text = `{ Contacts(where: { kind: { equals: dues } }) { totalDocs } countContacts(where: { kind: { equals: dues } }) { totalDocs } Contact(id: "${duesLog}") { kind } }`;
    const allowed = await graphql(text, desk);
    assert.deepEqual(allowed.body.data, { Contacts: { totalDocs: 1 }, countContacts: { totalDocs: 1 }, Contact: { kind: "dues" } });
    const refused = await graphql(text, trainer);
    assert.deepEqual(refused.body.data, { Contacts: { totalDocs: 0 }, countContacts: { totalDocs: 0 }, Contact: null });
  });

  it("are not on a trainer's follow-up list for today", async () => {
    // Somebody who owes money and has nothing else to follow up.
    const debtor = await joinOne(f, "debtor only");
    const payload = await getTestPayload();
    const withMoney = await loadGymToday(payload, f.gym.id, true);
    assert.equal(withMoney.bySubject.get(debtor)?.reason, "₹1,000 still to pay.");
    const without = await loadGymToday(payload, f.gym.id, false);
    assert.equal(without.bySubject.get(debtor), undefined);
    assert.doesNotMatch(JSON.stringify(without.items), /₹|to pay|"dues"/);
  });
});

describe("what was paid, and the prices", () => {
  it("the member page's data has the money for the front desk and none of it for a trainer", async () => {
    const page = async (who: "frontdesk" | "trainer") => {
      const user = f.gym.users[who];
      return (await loadMember(await requestAs(user), user, f.adult))!;
    };
    const allowed = await page("frontdesk");
    assert.deepEqual([allowed.member.dueAmount, allowed.terms.length, allowed.payments.length], [OWED, 1, 1]);
    assert.ok(allowed.followUps.some((contact) => contact.kind === "dues"));
    const refused = await page("trainer");
    assert.deepEqual([refused.member.dueAmount, refused.terms.length, refused.payments.length], [0, 0, 0]);
    assert.deepEqual(refused.followUps.map((contact) => contact.kind), ["call"]);
    assert.deepEqual(Object.keys(refused.covers[0]).sort(), ["endsOn", "id", "startsOn"], "only the days a plan covered");
  });

  it("payments and plan terms are closed to a trainer, whatever the question", async () => {
    for (const slug of ["payments", "memberships"]) {
      for (const path of ["", "/count", `/${f.ids[slug as "payments"]}`, `${query({ "where[member][equals]": f.adult })}`]) {
        assert.equal((await call("GET", `/api/${slug}${path}`, { token: desk })).status, 200);
        const refused = await call("GET", `/api/${slug}${path}`, { token: trainer });
        assert.equal(refused.status, 403, refused.text);
      }
    }
    for (const file of ["payments", "leads"]) {
      assert.equal((await call("GET", `/api/gym/export/${file}.csv`, { token: trainer })).status, 403);
    }
  });

  it("a plan's price is not shown to a trainer", async () => {
    const path = `/api/plans/${f.gym.plans.quarter}`;
    assert.equal((await call("GET", path, { token: desk })).body.price, 4000);
    const seen = await call("GET", path, { token: trainer });
    assert.equal(seen.body.name, "3 months", "the plan itself is");
    assert.equal(seen.body.price, undefined, `a trainer reads the price: ${seen.text}`);
  });
});

describe("refunds", () => {
  // The policy: only the owner and the manager give a refund (tests/roles.test.ts). The front desk
  // reads refunds, because it prints receipts and collects what is still due. A trainer reads no payment.
  it("are shown to the owner, the manager and the front desk, and not to a trainer", async () => {
    const memberId = await joinOne(f, "alpha refunded");
    const [{ id: paymentId }] = await sql<{ id: string }>("select id from payments where member_id = $1", [memberId]);
    await actions.refund(await contextAs(f.gym.users.owner), { paymentId });
    const [{ id: refundId }] = await sql<{ id: string }>("select id from payments where refund_of_id = $1", [paymentId]);

    const reads = async (token: string) => {
      const list = await call("GET", "/api/payments?limit=0&depth=0&where[amount][less_than]=0", { token });
      const gql = await graphql("{ Payments(limit: 0) { docs { id } } }", token);
      return {
        // A trainer is refused the whole list, so there are no rows to look through.
        "in the list": list.body.docs?.some((doc) => doc.id === refundId) ?? false,
        "by its id": (await call("GET", `/api/payments/${refundId}`, { token })).status === 200,
        "in GraphQL": gql.text.includes(refundId),
      };
    };
    const shown = { "in the list": true, "by its id": true, "in GraphQL": true };
    assert.deepEqual(await reads(await tokenOf(f.gym.users.owner)), shown);
    assert.deepEqual(await reads(await tokenOf(f.gym.users.manager)), shown);
    assert.deepEqual(await reads(desk), shown);
    assert.deepEqual(await reads(trainer), { "in the list": false, "by its id": false, "in GraphQL": false });
  });
});

describe("the receipt counter", () => {
  it("is shown to the owner and the manager only", async () => {
    for (const role of ROLES) {
      const token = await tokenOf(f.gym.users[role]);
      const allowed = role === "owner" || role === "manager";
      const rest = await call("GET", `/api/gyms/${f.gym.id}`, { token });
      assert.equal(rest.body.name, "alpha gym");
      assert.equal(typeof rest.body.nextReceipt === "number", allowed, `${role}: ${rest.text}`);
      const gql = await graphql(`{ Gym(id: "${f.gym.id}") { nextReceipt } }`, token);
      assert.equal(typeof (gql.body.data?.Gym as { nextReceipt: number | null }).nextReceipt === "number", allowed, `${role}: ${gql.text}`);
      const filter = await call("GET", "/api/gyms?where[nextReceipt][greater_than]=0", { token });
      assert.equal(filter.status, allowed ? 200 : 400, `${role}: ${filter.text}`);
    }
  });
});

describe("reminding somebody about money", () => {
  it("is for the desk: a trainer is refused, and the member stays on the desk's list", async () => {
    const memberId = await joinOne(f, "alpha debtor");
    const body = { memberId, kind: "dues", channel: "message" };
    const logged = async () => (await sql("select 1 from contacts where member_id = $1", [memberId])).length;
    const refused = await call("POST", "/api/gym/contact", { token: trainer, body });
    assert.deepEqual([refused.status, refused.body.error, await logged()], [403, "Your role cannot do this.", 0]);
    assert.equal((await call("POST", "/api/gym/contact", { token: desk, body })).status, 200);
    assert.equal(await logged(), 1);
  });

  it("a trainer may still write to a lead, which moves the lead on", async () => {
    const made = await call("POST", "/api/leads", { token: desk, body: newRecord("leads", f) });
    const leadId = made.body.doc!.id;
    const sent = await call("POST", "/api/gym/contact", { token: trainer, body: { leadId, kind: "enquiry", channel: "message" } });
    assert.equal(sent.status, 200, sent.text);
    const [lead] = await sql("select stage::text as stage, follow_up_on from leads where id = $1", [leadId]);
    assert.deepEqual(lead, { stage: "contacted", follow_up_on: addDays(indiaDay(), 2) });
  });
});

describe("what a plan may be", () => {
  const plan = (over: Record<string, unknown>) => call("POST", "/api/plans", { token: owner, body: { name: "Odd", months: 1, price: 100, active: true, ...over } });

  it("costs 0 or more in whole rupees, and lasts 1 to 36 whole months", async () => {
    for (const over of [{ price: -1 }, { price: -500 }, { price: 99.5 }, { price: null }, { months: 0 }, { months: -5 }, { months: 37 }, { months: 1.5 }, { months: null }]) {
      const refused = await plan(over);
      assert.equal(refused.status, 400, `${JSON.stringify(over)}: ${refused.text}`);
      const changed = await call("PATCH", `/api/plans/${f.gym.plans.quarter}`, { token: owner, body: over });
      assert.equal(changed.status, 400, `${JSON.stringify(over)}: ${changed.text}`);
    }
    for (const over of [{ price: 0 }, { months: 36 }]) {
      const made = await plan(over);
      assert.equal(made.status, 201, made.text);
    }
    assert.match((await plan({ months: 0 })).text, /Use whole months, from 1 to 36/);
    assert.match((await plan({ price: -1 })).text, /Use whole rupees, 0 or more/);
  });
});
