// What a pause, a return, a renewal and a refund do to a member's plan terms. However they are mixed, the terms
// follow each other day by day, none ends before it starts, and the member gets the days they paid for.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { endPlanChoice } from "../src/admin/payments/endPlanChoice.ts";
import { endedEarly } from "../src/admin/ui/format.ts";
import { addDays, addMonths, diffDays } from "../src/lib/dates.ts";
import * as actions from "../src/server/actions.ts";
import { joinBody } from "./fixtures.ts";
import { contextAs, createGym, resetDatabase, shutdown, sql, type Role, type TestGym } from "./helpers.ts";

const at = (day: string) => new Date(`${day}T12:00:00+05:30`);
const JOINED = "2027-01-05";
const FIRST_END = "2027-02-05";

let gym: TestGym;

before(async () => {
  gym = await createGym(await resetDatabase(), "alpha");
});

after(shutdown);

const as = (role: Role, day: string) => contextAs(gym.users[role], at(day));

interface Term {
  id: string;
  starts: string;
  ends: string;
  cancelled: string | null;
}

async function termsOf(memberId: string): Promise<Term[]> {
  return sql<Term>(
    "select id, starts_on as starts, ends_on as ends, cancelled_on as cancelled from memberships where member_id = $1 order by starts_on, sold_on, created_at",
    [memberId],
  );
}

async function memberOf(memberId: string) {
  const [row] = await sql<{ ends: string; plan: string; due: number }>(
    "select plan_ends_on as ends, plan_id as plan, due_amount::int as due from members where id = $1",
    [memberId],
  );
  return row;
}

const pausesOf = (memberId: string) => sql<{ from: string; until: string }>('select "from", until from pauses where member_id = $1 order by "from"', [memberId]);
const length = ({ starts, ends }: Term) => diffDays(ends, starts) + 1;

async function join(name: string, day = JOINED): Promise<string> {
  return (await actions.join(await as("frontdesk", day), { ...joinBody(gym, name), paid: 1500 })).memberId;
}

async function renew(memberId: string, day: string, planId = gym.plans.month): Promise<string> {
  const { endsOn } = await actions.renew(await as("frontdesk", day), { memberId, planId, paid: 1500, method: "upi" });
  return endsOn;
}

/** The payment for the member's nth term. */
async function paymentFor(memberId: string, n: number): Promise<string> {
  const term = (await termsOf(memberId))[n];
  return (await sql<{ id: string }>("select id from payments where membership_id = $1 and amount > 0 order by paid_at, receipt_number limit 1", [term.id]))[0].id;
}

/** No gap, no overlap, no end before a start, and the member's own end date is the last of them. */
async function inOrder(memberId: string): Promise<Term[]> {
  const terms = await termsOf(memberId);
  const list = JSON.stringify(terms);
  for (const [i, term] of terms.entries()) {
    assert.ok(term.ends >= term.starts, `a term ends before it starts: ${list}`);
    if (i > 0) assert.equal(term.starts, addDays(terms[i - 1].ends, 1), `the terms do not follow each other: ${list}`);
  }
  assert.equal((await memberOf(memberId)).ends, terms.at(-1)?.ends, list);
  return terms;
}

describe("a pause moves the running term's end, and both ends of every later one", () => {
  const PAUSED = "2027-01-10";

  for (const days of [60, 90]) {
    for (const bought of [0, 1, 2]) {
      // Back on the day the pause began, five days in, and on its last day.
      for (const used of [0, 5, days - 1]) {
        it(`${days} days, ${bought} renewals bought meanwhile, back after ${used}`, async () => {
          const memberId = await join(`pause ${days} ${bought} ${used}`);
          const paused = await actions.pause(await as("frontdesk", PAUSED), { memberId, days });
          assert.equal(paused.planEndsOn, addDays(FIRST_END, days));
          for (let i = 0; i < bought; i += 1) await renew(memberId, PAUSED);
          const was = await inOrder(memberId);

          const back = await actions.checkIn(await as("trainer", addDays(PAUSED, used)), { memberId });
          assert.equal(back.resumed, true);
          const now = await inOrder(memberId);
          assert.equal(now[0].ends, addDays(FIRST_END, used), "only the days really paused are added");
          assert.deepEqual(now.map(({ starts }) => starts)[0], JOINED);
          assert.deepEqual(now.slice(1).map(length), was.slice(1).map(length), "a renewal keeps its length");
          assert.deepEqual(await pausesOf(memberId), used ? [{ from: PAUSED, until: addDays(PAUSED, used - 1) }] : []);
        });
      }
    }
  }

  it("with a renewal bought before the pause", async () => {
    const memberId = await join("renewed first");
    await renew(memberId, "2027-01-08");
    const was = await inOrder(memberId);

    const paused = await actions.pause(await as("frontdesk", PAUSED), { memberId, days: 30 });
    assert.equal(paused.planEndsOn, addDays(was[1].ends, 30));
    const during = await inOrder(memberId);
    assert.deepEqual([during[0].ends, during[1].starts, during[1].ends], [addDays(FIRST_END, 30), addDays(was[1].starts, 30), addDays(was[1].ends, 30)]);

    const back = await actions.resume(await as("frontdesk", "2027-01-20"), { memberId });
    assert.equal(back.planEndsOn, addDays(was[1].ends, 10));
    assert.deepEqual((await inOrder(memberId)).map(({ ends }) => ends), [addDays(FIRST_END, 10), addDays(was[1].ends, 10)]);
  });

  it("when the follow-up list records the answer, and again after a first pause", async () => {
    const memberId = await join("asked twice");
    await renew(memberId, "2027-01-08");
    for (const day of ["2027-01-10", "2027-01-20"]) {
      await actions.recordOutcome(await as("trainer", day), { memberId, reply: "pause", pauseDays: 90 });
      await inOrder(memberId);
      await actions.checkIn(await as("frontdesk", addDays(day, 3)), { memberId });
    }
    assert.equal((await inOrder(memberId))[0].ends, addDays(FIRST_END, 6));
  });

  it("on the last day of the running term", async () => {
    const memberId = await join("last day");
    await renew(memberId, FIRST_END);
    await actions.pause(await as("frontdesk", FIRST_END), { memberId, days: 90 });
    await inOrder(memberId);
    await actions.checkIn(await as("frontdesk", FIRST_END), { memberId });
    assert.deepEqual((await inOrder(memberId)).map(({ starts, ends }) => [starts, ends]), [
      [JOINED, FIRST_END],
      ["2027-02-06", "2027-03-05"],
    ]);
  });

  it("and leaves terms that are over as they were", async () => {
    const memberId = await join("lapsed");
    await renew(memberId, "2027-06-10");
    await actions.pause(await as("frontdesk", "2027-06-12"), { memberId, days: 10 });
    assert.deepEqual((await termsOf(memberId)).map(({ starts, ends }) => [starts, ends]), [
      [JOINED, FIRST_END],
      ["2027-06-10", "2027-07-20"],
    ]);
  });
});

describe("an action counts from the terms, not from what the member's record says", () => {
  const spoil = (memberId: string) => sql("update members set plan_ends_on = '2027-01-06' where id = $1", [memberId]);

  it("a renewal", async () => {
    const memberId = await join("stale renewal");
    await spoil(memberId);
    assert.equal(await renew(memberId, "2027-01-20"), addMonths(FIRST_END, 1));
    await inOrder(memberId);
  });

  it("a pause", async () => {
    const memberId = await join("stale pause");
    await spoil(memberId);
    assert.equal((await actions.pause(await as("frontdesk", "2027-01-20"), { memberId, days: 7 })).planEndsOn, addDays(FIRST_END, 7));
    await inOrder(memberId);
  });
});

describe("a refund that ends a plan", () => {
  it("is refused while a later plan is waiting, and says to refund that one first", async () => {
    const memberId = await join("two terms");
    await renew(memberId, "2027-01-20");
    const was = await termsOf(memberId);
    const [first, second] = [await paymentFor(memberId, 0), await paymentFor(memberId, 1)];
    const owner = await as("owner", "2027-01-25");
    await assert.rejects(actions.refund(owner, { paymentId: first, endPlan: true }), /later plan.*6 February 2027.*Refund that one first/);
    assert.deepEqual(await termsOf(memberId), was);
    assert.equal((await sql("select 1 from payments where member_id = $1 and amount < 0", [memberId])).length, 0, "no money was given back");

    await actions.refund(owner, { paymentId: second, endPlan: true });
    await actions.refund(owner, { paymentId: first, endPlan: true });
    assert.deepEqual(await memberOf(memberId), { ends: "2027-01-25", plan: gym.plans.month, due: 0 });
  });

  it("also ends a later plan nobody has paid for, which has no payment to refund", async () => {
    const memberId = await join("unpaid renewal");
    await actions.renew(await as("frontdesk", "2027-01-20"), { memberId, planId: gym.plans.quarter, paid: 0 });
    await actions.refund(await as("owner", "2027-01-25"), { paymentId: await paymentFor(memberId, 0), endPlan: true });
    assert.deepEqual((await termsOf(memberId)).map(({ cancelled }) => cancelled), ["2027-01-25", "2027-01-25"]);
    assert.deepEqual(await memberOf(memberId), { ends: "2027-01-25", plan: gym.plans.month, due: 0 });
  });

  it("before the plan starts never makes it the member's plan, and never ends it before its start", async () => {
    const memberId = await join("not started");
    await renew(memberId, "2027-01-20", gym.plans.quarter);
    // The running plan ends on this very day, which used to be a tie that the cancelled one won.
    await actions.refund(await as("owner", FIRST_END), { paymentId: await paymentFor(memberId, 1), endPlan: true });
    const [running, cancelled] = await termsOf(memberId);
    assert.ok(cancelled.ends >= cancelled.starts, JSON.stringify(cancelled));
    assert.equal(cancelled.cancelled, FIRST_END);
    assert.equal(running.cancelled, null);
    assert.deepEqual(await memberOf(memberId), { ends: FIRST_END, plan: gym.plans.month, due: 0 });

    // The running plan can still be paused, and a new one follows it directly.
    assert.equal((await actions.pause(await as("frontdesk", FIRST_END), { memberId, days: 5 })).planEndsOn, addDays(FIRST_END, 5));
    await renew(memberId, FIRST_END);
    assert.equal((await termsOf(memberId)).filter((term) => !term.cancelled)[1].starts, addDays(FIRST_END, 6));
  });

  it("leaves a pause alone when the refunded plan is over", async () => {
    const memberId = await join("old plan");
    await renew(memberId, "2027-03-01");
    await actions.pause(await as("frontdesk", "2027-03-05"), { memberId, days: 20 });
    const was = [await pausesOf(memberId), (await memberOf(memberId)).ends];
    await actions.refund(await as("owner", "2027-03-10"), { paymentId: await paymentFor(memberId, 0), endPlan: true });
    assert.deepEqual([await pausesOf(memberId), (await memberOf(memberId)).ends], was);
  });

  it("ends the pause running on it", async () => {
    const memberId = await join("paused and refunded");
    await actions.pause(await as("frontdesk", "2027-01-10"), { memberId, days: 20 });
    await actions.refund(await as("owner", "2027-01-15"), { paymentId: await paymentFor(memberId, 0), endPlan: true });
    assert.deepEqual(await pausesOf(memberId), [{ from: "2027-01-10", until: "2027-01-15" }]);
    assert.equal((await memberOf(memberId)).ends, "2027-01-15");

    // A new plan on the same day. Coming back must not take a day off it that it was never given.
    await renew(memberId, "2027-01-15");
    await assert.rejects(actions.pause(await as("frontdesk", "2027-01-15"), { memberId, days: 5 }), /already paused/);
    await actions.checkIn(await as("frontdesk", "2027-01-15"), { memberId });
    assert.deepEqual((await inOrder(memberId)).map(({ starts, ends }) => [starts, ends]), [
      [JOINED, "2027-01-15"],
      ["2027-01-16", "2027-02-15"],
    ]);
    // Nor can the new plan be paused before it starts: the plan that runs today was ended.
    await assert.rejects(actions.pause(await as("frontdesk", "2027-01-15"), { memberId, days: 5 }), /ended by a refund/);
    await inOrder(memberId);
  });

  it("does not move the day it ended when a second payment for it is given back", async () => {
    const memberId = (await actions.join(await as("frontdesk", JOINED), { ...joinBody(gym, "two parts"), paid: 1000 })).memberId;
    const first = await paymentFor(memberId, 0);
    const { paymentId } = await actions.takePayment(await as("frontdesk", "2027-01-08"), { memberId, amount: 500, method: "cash" });
    await actions.refund(await as("owner", "2027-01-10"), { paymentId: first, endPlan: true });
    await actions.refund(await as("owner", "2027-01-20"), { paymentId, endPlan: true });
    const [term] = await termsOf(memberId);
    assert.deepEqual([term.ends, term.cancelled], ["2027-01-10", "2027-01-10"]);
    assert.deepEqual(await memberOf(memberId), { ends: "2027-01-10", plan: gym.plans.month, due: 0 });
  });
});

describe("a refund of a plan that is over", () => {
  const AFTER = "2027-02-10";
  const over = endPlanChoice("1 month", 1500, true);
  const running = endPlanChoice("1 month", 1500, false);
  const refundFirst = async (memberId: string, endPlan: boolean) =>
    actions.refund(await as("owner", AFTER), { paymentId: await paymentFor(memberId, 0), endPlan });

  it("as the dialog opens, leaves nothing due and the plan's dates alone", async () => {
    const memberId = await join("over");
    await refundFirst(memberId, over.tickedAtFirst);
    assert.deepEqual(await memberOf(memberId), { ends: FIRST_END, plan: gym.plans.month, due: 0 });
    const [term] = await termsOf(memberId);
    assert.deepEqual([term.ends, term.cancelled], [FIRST_END, AFTER]);
    assert.equal(endedEarly({ startsOn: term.starts, endsOn: term.ends, cancelledOn: term.cancelled }), false);
  });

  it("drops what was still unpaid on the plan as well, and says so before", async () => {
    const { memberId } = await actions.join(await as("frontdesk", JOINED), { ...joinBody(gym, "over, half paid"), paid: 1000 });
    assert.equal((await memberOf(memberId)).due, 500);
    assert.match(over.note(true), /Anything still unpaid on it is dropped too, and this payment cannot be entered again for it/);
    await refundFirst(memberId, over.tickedAtFirst);
    assert.equal((await memberOf(memberId)).due, 0);
    await assert.rejects(actions.takePayment(await as("frontdesk", AFTER), { memberId, amount: 1000, method: "cash" }), /Nothing is due/);
  });

  it("leaves a later plan alone, also one that is not paid yet", async () => {
    const memberId = await join("over, renewed on trust");
    await actions.renew(await as("frontdesk", "2027-01-20"), { memberId, planId: gym.plans.quarter, paid: 0 });
    const [, later] = await termsOf(memberId);
    await refundFirst(memberId, over.tickedAtFirst);
    assert.deepEqual((await termsOf(memberId))[1], later);
    assert.deepEqual(await memberOf(memberId), { ends: later.ends, plan: gym.plans.quarter, due: 4000 });
  });

  it("with the tick taken out, makes the money due again, and says so before", async () => {
    const memberId = await join("over, still owes");
    await refundFirst(memberId, false);
    assert.equal((await memberOf(memberId)).due, 1500);
    assert.match(over.note(false), /₹1,500 becomes due on it again/);
  });

  it("is asked in other words than for a plan that still runs, which ends only when somebody ticks it", async () => {
    assert.equal(over.label, "Nothing more is due on this plan");
    assert.doesNotMatch(over.note(true), /ends with it/);
    assert.deepEqual([running.label, running.tickedAtFirst], ["End the 1 month plan too", false]);
    assert.match(running.note(true), /later plan that nobody has paid for ends with it/);

    const memberId = await join("still runs");
    await actions.refund(await as("owner", "2027-01-15"), { paymentId: await paymentFor(memberId, 0), endPlan: true });
    const [term] = await termsOf(memberId);
    assert.equal(endedEarly({ startsOn: term.starts, endsOn: term.ends, cancelledOn: term.cancelled }), true);
  });

  it("did not end early when it was refunded before it started, so its receipt does not say so", () => {
    assert.equal(endedEarly({ startsOn: "2027-02-05", endsOn: "2027-02-05", cancelledOn: "2027-01-20" }), false);
  });
});
