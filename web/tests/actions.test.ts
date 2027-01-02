import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Payload } from "payload";
import * as actions from "../src/server/actions.ts";
import { Refused } from "../src/server/input.ts";
import { contextAs, createGym, resetDatabase, shutdown, sql, type TestGym } from "./helpers.ts";

// 2027-01-04 is a Monday. 12:00 in India is 06:30 UTC.
const at = (day: string, time = "12:00") => new Date(`${day}T${time}:00+05:30`);

let payload: Payload;
let gym: TestGym;

async function member(id: string) {
  return payload.findByID({ collection: "members", id, depth: 0, overrideAccess: true });
}

function joinInput(over: Record<string, unknown> = {}) {
  return {
    name: "Asha K",
    phone: "55500 00901",
    planId: gym.plans.month,
    trainerId: gym.users.trainer.id,
    trainingDays: [1, 3, 5],
    under18: false,
    messagesOk: true,
    paid: 1500,
    method: "upi",
    ...over,
  };
}

before(async () => {
  payload = await resetDatabase();
  gym = await createGym(payload, "alpha");
});

after(shutdown);

describe("joining, paying and renewing", () => {
  let memberId: string;

  it("creates the member, the plan term and the payment together, and works out dues", async () => {
    const desk = await contextAs(gym.users.frontdesk, at("2027-01-04"));
    const result = await actions.join(desk, joinInput({ paid: 1000 }));
    memberId = result.memberId;
    assert.equal(result.receiptNumber, "AL-000001");

    const m = await member(memberId);
    assert.equal(m.gym, gym.id);
    assert.equal(m.phone, "5550000901");
    assert.equal(m.joinedOn, "2027-01-04");
    assert.equal(m.planEndsOn, "2027-02-04");
    assert.equal(m.dueAmount, 500);
    assert.deepEqual(m.trainingDays, ["1", "3", "5"]);
  });

  it("refuses a phone number that is already a member's", async () => {
    const desk = await contextAs(gym.users.frontdesk, at("2027-01-04"));
    await assert.rejects(actions.join(desk, joinInput({ phone: "+91 5550000901" })), (error: Refused) => {
      assert.equal(error.status, 409);
      assert.match(error.message, /Asha K already has this number/);
      return true;
    });
    assert.equal((await sql("select 1 from members")).length, 1, "the failed join left nothing behind");
  });

  it("takes a part payment, then refuses more than is due", async () => {
    const desk = await contextAs(gym.users.frontdesk, at("2027-01-05"));
    const part = await actions.takePayment(desk, { memberId, amount: 200, method: "cash" });
    assert.equal(part.dueAmount, 300);
    assert.equal(part.receiptNumber, "AL-000002");
    await assert.rejects(actions.takePayment(desk, { memberId, amount: 301, method: "cash" }), /Only ₹300 is due/);
    const rest = await actions.takePayment(desk, { memberId, amount: 300, method: "card" });
    assert.equal(rest.dueAmount, 0);
    await assert.rejects(actions.takePayment(desk, { memberId, amount: 1, method: "cash" }), /Nothing is due/);
  });

  it("records a sale that is not a plan without touching dues", async () => {
    const desk = await contextAs(gym.users.frontdesk, at("2027-01-05"));
    await assert.rejects(actions.takePayment(desk, { memberId, amount: 300, method: "cash", other: true }), /is needed/);
    const sale = await actions.takePayment(desk, { memberId, amount: 300, method: "cash", other: true, note: "Locker" });
    assert.equal(sale.dueAmount, 0);
    const [row] = await sql<{ kind: string; membership_id: string | null }>("select kind, membership_id from payments where id = $1", [sale.paymentId]);
    assert.deepEqual(row, { kind: "other", membership_id: null });
  });

  it("renews from the day after the current plan ends, as a new row", async () => {
    const desk = await contextAs(gym.users.frontdesk, at("2027-01-20"));
    const renewed = await actions.renew(desk, { memberId, planId: gym.plans.quarter, discount: 500, paid: 3500, method: "upi" });
    assert.equal(renewed.endsOn, "2027-05-04");
    const terms = await sql<{ kind: string; starts_on: string; ends_on: string }>(
      "select kind, starts_on, ends_on from memberships where member_id = $1 order by starts_on",
      [memberId],
    );
    assert.deepEqual(terms, [
      { kind: "new", starts_on: "2027-01-04", ends_on: "2027-02-04" },
      { kind: "renewal", starts_on: "2027-02-05", ends_on: "2027-05-04" },
    ]);
    const m = await member(memberId);
    assert.equal(m.planEndsOn, "2027-05-04");
    assert.equal(m.dueAmount, 0);
    assert.equal(m.plan, gym.plans.quarter);
  });

  it("renews a lapsed plan from today", async () => {
    const desk = await contextAs(gym.users.frontdesk, at("2027-06-10"));
    const renewed = await actions.renew(desk, { memberId, planId: gym.plans.month, paid: 0 });
    assert.equal(renewed.endsOn, "2027-07-10");
    assert.equal(renewed.receiptNumber, null);
    assert.equal((await member(memberId)).dueAmount, 1500);
  });

  it("refunds a payment once, and only for an owner or manager", async () => {
    const [paid] = await sql<{ id: string }>(
      "select id from payments where member_id = $1 and amount = 3500",
      [memberId],
    );
    const desk = await contextAs(gym.users.frontdesk, at("2027-06-11"));
    await assert.rejects(actions.refund(desk, { paymentId: paid.id, endPlan: false }), /Your role cannot do this/);
    const owner = await contextAs(gym.users.owner, at("2027-06-11"));
    await actions.refund(owner, { paymentId: paid.id, endPlan: false });
    await assert.rejects(actions.refund(owner, { paymentId: paid.id, endPlan: false }), /already been refunded/);
    const [sum] = await sql<{ total: number }>("select sum(amount)::int as total from payments where membership_id = (select membership_id from payments where id = $1)", [paid.id]);
    assert.equal(sum.total, 0);
  });
});

describe("discounts, instalments and refunds", () => {
  let phone = 5550002000;

  async function joinOn(day: string, over: Record<string, unknown> = {}): Promise<string> {
    phone += 1;
    const desk = await contextAs(gym.users.frontdesk, at(day));
    return (await actions.join(desk, joinInput({ phone: String(phone), ...over }))).memberId;
  }

  async function firstPayment(memberId: string): Promise<string> {
    const [row] = await sql<{ id: string }>("select id from payments where member_id = $1 and amount > 0 order by paid_at limit 1", [memberId]);
    return row.id;
  }

  const counter = async () => (await sql<{ n: number }>("select next_receipt::int as n from gyms where id = $1", [gym.id]))[0].n;

  it("takes a discount off what is due, and off what can be paid", async () => {
    const memberId = await joinOn("2027-05-03", { discount: 300, paid: 1000 });
    assert.equal((await member(memberId)).dueAmount, 200);
    const [term] = await sql("select price::int as price, discount::int as discount from memberships where member_id = $1", [memberId]);
    assert.deepEqual(term, { price: 1500, discount: 300 });

    await assert.rejects(joinOn("2027-05-03", { discount: 300, paid: 1201 }), /Amount paid must be a whole number from 0 to 1200/);
    await assert.rejects(joinOn("2027-05-03", { discount: 1501, paid: 0 }), /Discount must be a whole number from 0 to 1500/);
    await assert.rejects(joinOn("2027-05-03", { discount: -1, paid: 0 }), /Discount/);
    await assert.rejects(joinOn("2027-05-03", { discount: 0.5, paid: 0 }), /Discount/);
  });

  it("lets a plan be given away", async () => {
    const memberId = await joinOn("2027-05-03", { discount: 1500, paid: 0 });
    assert.equal((await member(memberId)).dueAmount, 0);
    const desk = await contextAs(gym.users.frontdesk, at("2027-05-03"));
    await assert.rejects(actions.takePayment(desk, { memberId, amount: 1, method: "cash" }), /Nothing is due/);
  });

  it("joins with nothing paid: no payment, no receipt, the whole price due", async () => {
    const was = await counter();
    const desk = await contextAs(gym.users.frontdesk, at("2027-05-03"));
    const joined = await actions.join(desk, joinInput({ phone: "5550002900", paid: 0, method: undefined }));
    assert.equal(joined.receiptNumber, null);
    assert.equal(await counter(), was);
    assert.equal((await sql("select 1 from payments where member_id = $1", [joined.memberId])).length, 0);
    const m = await member(joined.memberId);
    assert.equal(m.dueAmount, 1500);
    assert.equal(m.planEndsOn, "2027-06-03");
  });

  it("will not take money without saying how it was paid", async () => {
    await assert.rejects(joinOn("2027-05-03", { paid: 500, method: undefined }), /Payment method/);
    await assert.rejects(joinOn("2027-05-03", { paid: 500, method: "cheque" }), /Payment method/);
  });

  it("takes a renewal in instalments", async () => {
    const memberId = await joinOn("2027-05-03");
    const may20 = await contextAs(gym.users.frontdesk, at("2027-05-20"));
    await actions.renew(may20, { memberId, planId: gym.plans.quarter, discount: 400, paid: 1000, method: "upi" });
    assert.equal((await member(memberId)).dueAmount, 2600);

    const june = await contextAs(gym.users.frontdesk, at("2027-06-20"));
    assert.equal((await actions.takePayment(june, { memberId, amount: 1600, method: "cash" })).dueAmount, 1000);
    assert.equal((await actions.takePayment(june, { memberId, amount: 1000, method: "card" })).dueAmount, 0);
    const paid = await sql(
      `select p.kind::text as kind, p.amount::int as amount from payments p join memberships t on t.id = p.membership_id
       where p.member_id = $1 and t.kind = 'renewal' order by p.paid_at, p.receipt_number`,
      [memberId],
    );
    assert.deepEqual(paid, [1000, 1600, 1000].map((amount) => ({ kind: "renewal", amount })));
    assert.equal((await member(memberId)).planEndsOn, "2027-09-03", "paying does not move the end date");
  });

  it("adds up what is due on two terms, and takes money for the older one first", async () => {
    const memberId = await joinOn("2027-05-03", { paid: 0 });
    const desk = await contextAs(gym.users.frontdesk, at("2027-05-20"));
    await actions.renew(desk, { memberId, planId: gym.plans.quarter, paid: 0 });
    assert.equal((await member(memberId)).dueAmount, 5500);

    // One payment belongs to one term, so each has its own receipt.
    await assert.rejects(actions.takePayment(desk, { memberId, amount: 5500, method: "cash" }), /Only ₹1,500 is due on this plan/);
    assert.equal((await actions.takePayment(desk, { memberId, amount: 1500, method: "cash" })).dueAmount, 4000);
    assert.equal((await actions.takePayment(desk, { memberId, amount: 4000, method: "cash" })).dueAmount, 0);
    const kinds = await sql<{ kind: string }>("select kind::text as kind from payments where member_id = $1 order by receipt_number", [memberId]);
    assert.deepEqual(kinds.map((row) => row.kind), ["new", "renewal"]);
  });

  it("a sale that is not a plan never pays off a plan", async () => {
    const memberId = await joinOn("2027-05-03", { paid: 0 });
    const desk = await contextAs(gym.users.frontdesk, at("2027-05-04"));
    const sale = await actions.takePayment(desk, { memberId, amount: 700, method: "cash", other: true, note: "Shaker and towel" });
    assert.equal(sale.dueAmount, 1500);
  });

  it("a refund that keeps the plan makes the money due again", async () => {
    const memberId = await joinOn("2027-05-03", { paid: 1000 });
    const owner = await contextAs(gym.users.owner, at("2027-05-10"));
    await actions.refund(owner, { paymentId: await firstPayment(memberId) });
    const m = await member(memberId);
    assert.equal(m.dueAmount, 1500);
    assert.equal(m.planEndsOn, "2027-06-03");
  });

  it("a refund that ends the plan stops it today and clears what was due on it", async () => {
    const memberId = await joinOn("2027-05-03", { paid: 1000 });
    const paymentId = await firstPayment(memberId);
    const owner = await contextAs(gym.users.owner, at("2027-05-10"));
    const { receiptNumber } = await actions.refund(owner, { paymentId, endPlan: true });

    const m = await member(memberId);
    assert.equal(m.dueAmount, 0);
    assert.equal(m.planEndsOn, "2027-05-10");
    const [term] = await sql("select ends_on, cancelled_on from memberships where member_id = $1", [memberId]);
    assert.deepEqual(term, { ends_on: "2027-05-10", cancelled_on: "2027-05-10" });
    const [refund] = await sql(
      "select amount::int as amount, method::text as method, kind::text as kind, receipt_number, note from payments where refund_of_id = $1",
      [paymentId],
    );
    const [original] = await sql<{ receipt_number: string }>("select receipt_number from payments where id = $1", [paymentId]);
    assert.deepEqual(refund, { amount: -1000, method: "upi", kind: "new", receipt_number: receiptNumber, note: `Refund of ${original.receipt_number}` });

    const [row] = await sql<{ id: string }>("select id from payments where refund_of_id = $1", [paymentId]);
    await assert.rejects(actions.refund(owner, { paymentId: row.id }), /A refund cannot be refunded/);
  });

  it("refunding a plan that already ended does not move its last day", async () => {
    const memberId = await joinOn("2027-05-03");
    const owner = await contextAs(gym.users.owner, at("2027-07-01"));
    await actions.refund(owner, { paymentId: await firstPayment(memberId), endPlan: true });
    assert.equal((await member(memberId)).planEndsOn, "2027-06-03");
  });

  it("refunding a renewal leaves the plan before it as it was", async () => {
    const memberId = await joinOn("2027-05-03", { paid: 900 });
    const desk = await contextAs(gym.users.frontdesk, at("2027-05-20"));
    await actions.renew(desk, { memberId, planId: gym.plans.quarter, paid: 4000, method: "card" });
    const [renewal] = await sql<{ id: string }>("select id from payments where member_id = $1 and kind = 'renewal'", [memberId]);
    const owner = await contextAs(gym.users.owner, at("2027-05-21"));
    await actions.refund(owner, { paymentId: renewal.id, endPlan: true });
    const m = await member(memberId);
    assert.equal(m.planEndsOn, "2027-06-03");
    assert.equal(m.plan, gym.plans.month);
    assert.equal(m.dueAmount, 600, "what was due on the first plan still is");
  });

  it("a plan ended by a refund cannot be brought back by pausing it", async () => {
    const memberId = await joinOn("2027-05-03");
    const desk = await contextAs(gym.users.frontdesk, at("2027-06-04"));
    await actions.renew(desk, { memberId, planId: gym.plans.quarter, paid: 4000, method: "card" });
    const [renewal] = await sql<{ id: string }>("select id from payments where member_id = $1 and kind = 'renewal'", [memberId]);
    const terms = () => sql("select kind::text as kind, ends_on from memberships where member_id = $1 order by starts_on", [memberId]);
    const owner = await contextAs(gym.users.owner, at("2027-06-10"));
    await actions.refund(owner, { paymentId: renewal.id, endPlan: true });
    const ended = [
      { kind: "new", ends_on: "2027-06-03" },
      { kind: "renewal", ends_on: "2027-06-10" },
    ];
    assert.deepEqual(await terms(), ended);
    await actions.pause(owner, { memberId, days: 30 }).catch(() => undefined);
    assert.deepEqual(await terms(), ended);
  });

  it("a member whose paused plan was refunded can still check in", async () => {
    const memberId = await joinOn("2027-05-03");
    const owner = await contextAs(gym.users.owner, at("2027-05-10"));
    await actions.pause(owner, { memberId, days: 14 });
    await actions.refund(owner, { paymentId: await firstPayment(memberId), endPlan: true });
    const later = await contextAs(gym.users.frontdesk, at("2027-05-12"));
    const visit = await actions.checkIn(later, { memberId });
    assert.equal(visit.already, false);
    assert.equal(visit.expired, true);
    assert.equal((await member(memberId)).lastVisitOn, "2027-05-12");
  });
});

describe("check-in and pauses", () => {
  let memberId: string;

  before(async () => {
    const desk = await contextAs(gym.users.frontdesk, at("2027-02-01"));
    memberId = (await actions.join(desk, joinInput({ name: "Ravi T", phone: "5550000902" }))).memberId;
  });

  it("records one check-in a day, on the Indian calendar day", async () => {
    // 00:10 in India on 2 February is still 1 February in UTC.
    const desk = await contextAs(gym.users.frontdesk, at("2027-02-02", "00:10"));
    const first = await actions.checkIn(desk, { memberId });
    assert.deepEqual(first, { already: false, expired: false, dueAmount: 0, resumed: false });
    const second = await actions.checkIn(desk, { memberId });
    assert.equal(second.already, true);
    const days = await sql<{ day: string }>("select day from attendance where member_id = $1", [memberId]);
    assert.deepEqual(days, [{ day: "2027-02-02" }]);
    assert.equal((await member(memberId)).lastVisitOn, "2027-02-02");
  });

  it("keeps two simultaneous check-ins to one row", async () => {
    const [a, b] = await Promise.all([
      contextAs(gym.users.frontdesk, at("2027-02-03", "07:00")),
      contextAs(gym.users.trainer, at("2027-02-03", "07:00")),
    ]);
    const results = await Promise.all([actions.checkIn(a, { memberId }), actions.checkIn(b, { memberId })]);
    assert.deepEqual(results.map((r) => r.already).sort(), [false, true]);
    const [count] = await sql<{ n: number }>("select count(*)::int as n from attendance where member_id = $1 and day = '2027-02-03'", [memberId]);
    assert.equal(count.n, 1);
  });

  it("adds paused days to the plan, and gives unused ones back at the next check-in", async () => {
    const desk = await contextAs(gym.users.frontdesk, at("2027-02-04"));
    const paused = await actions.pause(desk, { memberId, days: 14 });
    assert.deepEqual(paused, { until: "2027-02-17", planEndsOn: "2027-03-15" });
    await assert.rejects(actions.pause(desk, { memberId, days: 7 }), /already paused/);

    const later = await contextAs(gym.users.frontdesk, at("2027-02-09"));
    const back = await actions.checkIn(later, { memberId });
    assert.equal(back.resumed, true);
    assert.equal((await member(memberId)).planEndsOn, "2027-03-06");
    const pauses = await sql("select \"from\", until from pauses where member_id = $1", [memberId]);
    assert.deepEqual(pauses, [{ from: "2027-02-04", until: "2027-02-08" }]);
  });
});

describe("follow-up log", () => {
  let memberId: string;

  before(async () => {
    const desk = await contextAs(gym.users.frontdesk, at("2027-03-01"));
    memberId = (await actions.join(desk, joinInput({ name: "Meena S", phone: "5550000903", planId: gym.plans.quarter, paid: 4000 }))).memberId;
  });

  it("turns each outcome into its next step", async () => {
    const trainer = await contextAs(gym.users.trainer, at("2027-03-10"));
    await actions.logContact(trainer, { memberId, kind: "week", channel: "message" });
    await actions.recordOutcome(trainer, { memberId, reply: "coming" });
    assert.equal((await member(memberId)).snoozedUntil, "2027-03-13");
    const [contact] = await sql<{ reply: string; channel: string; by_id: string }>("select reply, channel, by_id from contacts where member_id = $1", [memberId]);
    assert.deepEqual(contact, { reply: "coming", channel: "message", by_id: gym.users.trainer.id });

    await actions.logContact(trainer, { memberId, kind: "call", channel: "call" });
    await actions.recordOutcome(trainer, { memberId, reply: "call-me" });
    const tasks = await sql<{ id: string; text: string; assignee_id: string; done: boolean }>("select id, text, assignee_id, done from tasks where member_id = $1", [memberId]);
    assert.equal(tasks.length, 1);
    assert.equal(tasks[0].assignee_id, gym.users.trainer.id);

    await actions.logContact(trainer, { memberId, kind: "task", channel: "call", taskId: tasks[0].id });
    const [done] = await sql<{ done: boolean }>("select done from tasks where id = $1", [tasks[0].id]);
    assert.equal(done.done, true);

    await actions.recordOutcome(trainer, { memberId, reply: "pause", pauseDays: 7 });
    assert.equal((await member(memberId)).planEndsOn, "2027-06-08");
  });

  it("a trainer pauses a plan by recording that the member asked for it, and in no other way", async () => {
    const desk = await contextAs(gym.users.frontdesk, at("2027-03-01"));
    const asked = (await actions.join(desk, joinInput({ name: "Rohit P", phone: "5550000904" }))).memberId;
    // One month from 1 March.
    const endsOn = "2027-04-01";
    assert.equal((await member(asked)).planEndsOn, endsOn);
    const trainer = await contextAs(gym.users.trainer, at("2027-03-10"));
    const pauses = () => sql('select "from", until from pauses where member_id = $1', [asked]);

    // Pausing and resuming on their own belong to the desk.
    const refused = (error: unknown) => error instanceof Refused && error.status === 403;
    await assert.rejects(actions.pause(trainer, { memberId: asked, days: 7 }), refused);
    await assert.rejects(actions.resume(trainer, { memberId: asked }), refused);
    assert.deepEqual(await pauses(), []);
    assert.equal((await member(asked)).planEndsOn, endsOn);

    // What the member said on a follow-up call is the trainer's to record, and "pause" pauses the plan.
    await actions.logContact(trainer, { memberId: asked, kind: "call", channel: "call" });
    await actions.recordOutcome(trainer, { memberId: asked, reply: "pause", pauseDays: 7 });
    assert.deepEqual(await pauses(), [{ from: "2027-03-10", until: "2027-03-16" }]);
    assert.equal((await member(asked)).planEndsOn, "2027-04-08");
  });

  it("moves a lead's next follow-up two days on when staff open a chat", async () => {
    const desk = await contextAs(gym.users.frontdesk, at("2027-03-10"));
    const lead = await payload.create({
      collection: "leads",
      data: { gym: gym.id, name: "Tanvi M", phone: "5550000950", source: "website", stage: "new" },
      req: desk.req,
      depth: 0,
      overrideAccess: false,
    });
    assert.equal(lead.gym, gym.id);
    assert.equal(lead.stage, "new");
    await actions.logContact(desk, { leadId: lead.id, kind: "enquiry", channel: "message" });
    const after = await payload.findByID({ collection: "leads", id: lead.id, depth: 0, overrideAccess: true });
    assert.equal(after.stage, "contacted");
    assert.equal(after.followUpOn, "2027-03-12");

    const joined = await actions.join(desk, joinInput({ name: "Tanvi M", phone: "5550000950", leadId: lead.id }));
    const closed = await payload.findByID({ collection: "leads", id: lead.id, depth: 0, overrideAccess: true });
    assert.equal(closed.stage, "joined");
    assert.equal(closed.member, joined.memberId);
  });
});

describe("receipt numbers", () => {
  it("stay unique when two desks take payments at the same moment", async () => {
    const desk = await contextAs(gym.users.frontdesk, at("2027-04-01"));
    const people = await Promise.all(
      [0, 1, 2, 3, 4, 5].map((i) => actions.join(desk, joinInput({ name: `Crowd ${i}`, phone: `555000096${i}`, paid: 0 }))),
    );
    const contexts = await Promise.all(people.map(() => contextAs(gym.users.frontdesk, at("2027-04-01"))));
    const receipts = await Promise.all(
      people.map((p, i) => actions.takePayment(contexts[i], { memberId: p.memberId, amount: 100, method: "cash" })),
    );
    const numbers = receipts.map((r) => r.receiptNumber);
    assert.equal(new Set(numbers).size, numbers.length, numbers.join(", "));
    const [dupes] = await sql<{ n: number }>("select count(*)::int - count(distinct receipt_number)::int as n from payments");
    assert.equal(dupes.n, 0);
  });
});
