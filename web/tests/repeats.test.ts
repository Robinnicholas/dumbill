// The desk presses Save, it is saved, and the connection drops before the answer arrives. They press again.
// The dialog sends the same request id both times, so the second press finds what the first one saved.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { postAction } from "../src/admin/ui/api.ts";
import { type Fixture, joinBody, joinOne, newRecord, seedGym, snapshot } from "./fixtures.ts";
import { atOnce, call, resetDatabase, shutdown, sql, tokenOf } from "./helpers.ts";

let f: Fixture;
let other: Fixture;
let owner: string;
let strangers: string;

before(async () => {
  const payload = await resetDatabase();
  f = await seedGym(payload, "alpha");
  other = await seedGym(payload, "beta");
  owner = await tokenOf(f.gym.users.owner);
  strangers = await tokenOf(other.gym.users.owner);
});

after(shutdown);

type Body = Record<string, unknown>;
const post = (path: string, body: Body, token = owner) => call("POST", `/api/gym/${path}`, { token, body });

/** What each dialog sends, each time about somebody new, and the same with one thing changed. */
const ACTIONS: Record<string, { path: string; body: () => Promise<Body>; changed: Body }> = {
  "a new member": { path: "join", body: async () => joinBody(f.gym, "Joiner"), changed: { messagesOk: false } },
  "a new member who pays later": { path: "join", body: async () => ({ ...joinBody(f.gym, "Joiner"), paid: 0 }), changed: { name: "Another name" } },
  "a lead who joins": {
    path: "join",
    body: async () => {
      const lead = await call("POST", "/api/leads", { token: owner, body: newRecord("leads", f) });
      return { ...joinBody(f.gym, "Converted"), leadId: lead.body.doc!.id };
    },
    changed: { paid: 1 },
  },
  "a renewal": {
    path: "renew",
    body: async () => ({ memberId: await joinOne(f, "Renewer"), planId: f.gym.plans.month, paid: 700, method: "upi" }),
    changed: { discount: 100 },
  },
  "a renewal to be paid later": {
    path: "renew",
    body: async () => ({ memberId: await joinOne(f, "Renewer"), planId: f.gym.plans.month, paid: 0 }),
    changed: { planId: "quarter" },
  },
  "a payment": {
    path: "payment",
    body: async () => ({ memberId: await joinOne(f, "Payer", { paid: 500 }), amount: 300, method: "cash" }),
    changed: { amount: 400 },
  },
  "another sale": {
    path: "payment",
    body: async () => ({ memberId: await joinOne(f, "Buyer"), amount: 300, method: "cash", other: true, note: "Locker" }),
    changed: { note: "Towel" },
  },
  "a refund": {
    path: "refund",
    body: async () => {
      const [payment] = await sql<{ id: string }>("select id from payments where member_id = $1", [await joinOne(f, "Refunded")]);
      return { paymentId: payment.id, endPlan: false };
    },
    changed: { endPlan: true },
  },
};

describe("a request id that is somebody's phone number", () => {
  it("does not make two joins wait for each other", async () => {
    const joins = await Promise.all([1, 2].map(async () => {
      const lead = await call("POST", "/api/leads", { token: owner, body: newRecord("leads", f) });
      return { ...joinBody(f.gym, "Crossed"), leadId: lead.body.doc!.id, phone: lead.body.doc!.phone as string };
    }));
    const [one, two] = joins;
    // Held at their leads, both have taken their request id and neither its phone number.
    const replies = await atOnce("select 1 from leads where id = any($1) for update", [joins.map((join) => join.leadId)], [
      () => post("join", { ...one, requestId: two.phone }),
      () => post("join", { ...two, requestId: one.phone }),
    ]);
    assert.deepEqual(replies.map((reply) => reply.status), [200, 200]);
  });
});

describe("pressing Save again after a lost answer", () => {
  for (const [what, { path, body, changed }] of Object.entries(ACTIONS)) {
    it(`${what} is saved once, and the second press gets the first answer`, async () => {
      const sent = { ...(await body()), requestId: randomUUID() };
      const first = await post(path, sent);
      assert.equal(first.status, 200, first.text);
      const saved = await snapshot(f.gym.id);
      const second = await post(path, sent);
      assert.deepEqual([second.status, second.body], [200, first.body]);
      assert.deepEqual(await snapshot(f.gym.id), saved, "nothing was saved twice");
    });

    it(`${what}: also when the second press arrives while the first is still being saved`, async () => {
      const sent = { ...(await body()), requestId: randomUUID() };
      const replies = await atOnce("select 1 from gyms where id = $1 for update", [f.gym.id], [() => post(path, sent), () => post(path, sent)]);
      assert.deepEqual(replies.map((reply) => reply.status), [200, 200], replies.map((reply) => reply.text).join("\n"));
      assert.deepEqual(replies[0].body, replies[1].body);
    });

    it(`${what}: with something changed in between, they are told to check, and nothing is saved`, async () => {
      const sent = { ...(await body()), requestId: randomUUID() };
      assert.equal((await post(path, sent)).status, 200);
      const saved = await snapshot(f.gym.id);
      const edited = changed.planId ? { planId: f.gym.plans.quarter } : changed;
      const second = await post(path, { ...sent, ...edited });
      assert.equal(second.status, 409, second.text);
      assert.match(second.body.error!, /already saved with other details/);
      assert.deepEqual(await snapshot(f.gym.id), saved);
    });
  }

  it("a press that was refused does not use the id up", async () => {
    const requestId = randomUUID();
    const memberId = await joinOne(f, "Payer", { paid: 500 });
    assert.equal((await post("payment", { memberId, amount: 9999, method: "cash", requestId })).status, 400);
    assert.equal((await post("payment", { memberId, amount: 100, method: "cash", requestId })).status, 200);
  });

  it("without the id, or with another one, the same details are a second sale", async () => {
    const body = { memberId: await joinOne(f, "Buyer"), amount: 50, method: "cash", other: true, note: "Water" };
    for (const extra of [{}, {}, { requestId: randomUUID() }, { requestId: randomUUID() }]) assert.equal((await post("payment", { ...body, ...extra })).status, 200);
    assert.equal((await sql("select 1 from payments where member_id = $1 and note = 'Water'", [body.memberId])).length, 4);
  });

  it("an id used in one gym says nothing in another", async () => {
    const requestId = randomUUID();
    const mine = await post("join", { ...joinBody(f.gym, "Mine"), requestId });
    const theirs = await post("join", { ...joinBody(other.gym, "Theirs"), requestId }, strangers);
    assert.deepEqual([mine.status, theirs.status], [200, 200], theirs.text);
    assert.notEqual(mine.body.memberId, theirs.body.memberId);
  });

  it("an id that is not a short text is refused", async () => {
    const body = { memberId: f.adult, amount: 50, method: "cash", other: true, note: "Water" };
    for (const requestId of [5, {}, "", "x".repeat(65)]) assert.equal((await post("payment", { ...body, requestId })).status, 400);
  });
});

describe("what the dialog says when the answer is lost", () => {
  const offline = async () => {
    throw new TypeError("Failed to fetch");
  };

  it("pressing again is safe when the request has an id, and otherwise to look first", async (t) => {
    t.mock.method(globalThis, "fetch", offline);
    await assert.rejects(postAction("payment", { requestId: "1" }), /may have been saved.*Pressing again is safe/);
    await assert.rejects(postAction("pause", {}), /may have been saved.*Check before you press again/);
  });

  it("the same when a half answer or a proxy's error page arrives", async (t) => {
    for (const status of [200, 502]) {
      t.mock.method(globalThis, "fetch", async () => new Response("<html>", { status }));
      await assert.rejects(postAction("payment", { requestId: "1" }), /may have been saved.*Pressing again is safe/);
    }
  });

  it("the server's own refusal is shown as it is", async (t) => {
    t.mock.method(globalThis, "fetch", async () => Response.json({ error: "Nothing is due from this member." }, { status: 409 }));
    await assert.rejects(postAction("payment", { requestId: "1" }), { message: "Nothing is due from this member." });
  });
});
