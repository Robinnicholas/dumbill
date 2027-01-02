// Two people at two desks pressing the same button at the same moment, through the real request
// handlers. `atOnce` in helpers.ts holds the requests at a lock until every one of them is inside
// its own transaction, so they do overlap. Each race uses fresh members and is run several times,
// with the other request first in every second round. What counts is the rows left behind, not only
// the replies.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { addDays, addMonths, diffDays } from "../src/lib/dates.ts";
import { indiaDay } from "../src/lib/india.ts";
import * as actions from "../src/server/actions.ts";
import { dbOf } from "../src/server/db.ts";
import { refreshMembers } from "../src/server/derived.ts";
import { type Fixture, joinBody, joinOne, newPhone, newRecord, seedGym, snapshot } from "./fixtures.ts";
import { atOnce, call, contextAs, getTestPayload, type Reply, resetDatabase, shutdown, sql, tokenOf } from "./helpers.ts";

const ROUNDS = [1, 2, 3, 4, 5];

// Where the requests are held. Each server function needs the row, and a new member needs the table.
const MEMBER = "select 1 from members where id = $1 for update";
const LEAD = "select 1 from leads where id = $1 for update";
const GYM = "select 1 from gyms where id = $1 for update";
const NEW_MEMBERS = "lock table members in share mode";

const today = indiaDay();
/** The last day of the one-month plan that joinOne sells today. */
const PLAN_END = addMonths(today, 1);

let a: Fixture;
let b: Fixture;
let owner: string;
let manager: string;
let desk: string;
let trainer: string;
let deskB: string;

before(async () => {
  const payload = await resetDatabase();
  a = await seedGym(payload, "alpha");
  b = await seedGym(payload, "bravo");
  [owner, manager, desk, trainer, deskB] = await Promise.all([
    tokenOf(a.gym.users.owner),
    tokenOf(a.gym.users.manager),
    tokenOf(a.gym.users.frontdesk),
    tokenOf(a.gym.users.trainer),
    tokenOf(b.gym.users.frontdesk),
  ]);
});

after(shutdown);

const post = (path: string, token: string, body: unknown) => call("POST", `/api/gym/${path}`, { token, body });
const statuses = (replies: Reply[]) => replies.map((r) => r.status).sort();
const said = (replies: Reply[]) => replies.map((r) => `${r.status} ${r.text}`).join(" and ");
/** The same requests, with the other one first in every second round. */
const inTurn = <T>(round: number, requests: T[]): T[] => (round % 2 ? requests : requests.toReversed());

async function countOf(table: string, memberId: string): Promise<number> {
  return (await sql<{ n: number }>(`select count(*)::int as n from ${table} where member_id = $1`, [memberId]))[0].n;
}

interface Term {
  kind: string;
  starts_on: string;
  ends_on: string;
  cancelled_on: string | null;
}

/** What is stored about one member, for the checks after each race. */
async function stored(memberId: string) {
  const [member] = await sql<{ due: number; ends: string; snoozed: string | null }>(
    "select due_amount::int as due, plan_ends_on as ends, snoozed_until as snoozed from members where id = $1",
    [memberId],
  );
  const terms = await sql<Term>("select kind::text as kind, starts_on, ends_on, cancelled_on from memberships where member_id = $1 order by starts_on", [memberId]);
  const amounts = (await sql<{ amount: number }>("select amount::int as amount from payments where member_id = $1 order by amount", [memberId])).map((row) => row.amount);
  const pauses = await sql<{ from: string; until: string }>('select "from", until from pauses where member_id = $1', [memberId]);
  return { ...member, terms, amounts, pauses };
}

async function firstPayment(memberId: string): Promise<string> {
  return (await sql<{ id: string }>("select id from payments where member_id = $1 and amount > 0 order by paid_at limit 1", [memberId]))[0].id;
}

/** Every receipt number of a gym, used once each, with none missing, and the counter standing at the next one. */
async function receiptsAreWhole(f: Fixture, prefix: string): Promise<void> {
  const numbers = await sql<{ n: string }>("select receipt_number as n from payments where gym_id = $1 order by receipt_number", [f.gym.id]);
  assert.ok(numbers.length > 0);
  const expected = numbers.map((_, i) => `${prefix}-${String(i + 1).padStart(6, "0")}`);
  assert.deepEqual(numbers.map((row) => row.n), expected);
  const [gym] = await sql<{ next: number }>("select next_receipt::int as next from gyms where id = $1", [f.gym.id]);
  assert.equal(gym.next, numbers.length + 1);
}

describe("at the same moment", { timeout: 120_000 }, () => {
  it("three desks checking in one member make one visit", async () => {
    for (const round of ROUNDS) {
      const memberId = await joinOne(a, `visitor ${round}`);
      const replies = await atOnce(MEMBER, [memberId], [desk, owner, manager].map((token) => () => post("check-in", token, { memberId })));
      assert.deepEqual(statuses(replies), [200, 200, 200], said(replies));
      assert.equal(replies.filter((r) => r.body.already === false).length, 1, "one of them is told it is new");
      assert.equal(await countOf("attendance", memberId), 1);
    }
  });

  it("six payments waiting for the next receipt number each get their own", async () => {
    for (const round of ROUNDS) {
      const people = await Promise.all([0, 1, 2, 3, 4, 5].map((i) => joinOne(a, `queue ${round}.${i}`)));
      const replies = await atOnce(GYM, [a.gym.id], people.map((memberId, i) => () => post("payment", i % 2 ? desk : owner, { memberId, amount: 100, method: "cash" })));
      assert.deepEqual(statuses(replies), [200, 200, 200, 200, 200, 200], said(replies));
      assert.equal(new Set(replies.map((r) => r.body.receiptNumber)).size, 6);
      await receiptsAreWhole(a, "AL");
    }
  });

  it("payments in two gyms get unique receipt numbers with no gaps, each gym its own", async () => {
    for (const round of ROUNDS) {
      // More requests than the pool has connections, so some also have to wait for one.
      const people = [0, 1, 2, 3, 4, 5, 6];
      const inA = await Promise.all(people.map((i) => joinOne(a, `payer ${round}.${i}`)));
      const inB = await Promise.all(people.map((i) => joinOne(b, `payer ${round}.${i}`)));
      const pay = (token: string, memberId: string) => post("payment", token, { memberId, amount: 100 + round, method: "cash" });
      const replies = await Promise.all(people.flatMap((i) => [pay(i % 2 ? desk : owner, inA[i]), pay(deskB, inB[i])]));
      assert.ok(replies.every((r) => r.status === 200), said(replies));
      assert.equal(new Set(replies.map((r) => r.body.receiptNumber)).size, replies.length);
      await receiptsAreWhole(a, "AL");
      await receiptsAreWhole(b, "BR");
    }
  });

  it("two desks taking the last of what one member owes take it once", async () => {
    for (const round of ROUNDS) {
      const memberId = await joinOne(a, `debtor ${round}`);
      const replies = await atOnce(MEMBER, [memberId], [desk, owner].map((token) => () => post("payment", token, { memberId, amount: 1000, method: "upi" })));
      assert.deepEqual(statuses(replies), [200, 409], said(replies));
      const { amounts, due } = await stored(memberId);
      assert.deepEqual({ amounts, due }, { amounts: [500, 1000], due: 0 });
    }
    await receiptsAreWhole(a, "AL");
  });

  it("two joins with one phone number make one member, and the other leaves nothing behind", async () => {
    for (const round of ROUNDS) {
      const phone = newPhone();
      const body = (name: string, written: string) => ({ ...joinBody(a.gym, `${name} ${round}`), phone: written });
      const count = async () =>
        (await sql<{ n: number }>("select (select count(*) from memberships)::int + (select count(*) from payments)::int as n"))[0].n;
      const was = await count();
      // Both have already looked for the number, and found it free, when they are let go.
      const replies = await atOnce(
        NEW_MEMBERS,
        [],
        inTurn(round, [
          () => post("join", desk, body("First", phone)),
          () => post("join", owner, body("Second", `+91 ${phone.slice(0, 5)} ${phone.slice(5)}`)),
        ]),
      );
      const won = replies.filter((r) => r.status === 200);
      const lost = replies.filter((r) => r.status === 400 || r.status === 409);
      assert.deepEqual([won.length, lost.length], [1, 1], said(replies));
      assert.equal((await sql("select 1 from members where gym_id = $1 and phone = $2", [a.gym.id, phone])).length, 1);
      assert.equal(await count(), was + 2, "one plan term and one payment");
    }
    await receiptsAreWhole(a, "AL");
  });

  it("two members given one phone number: one of them gets it", async () => {
    for (const round of ROUNDS) {
      const people = [await joinOne(a, `mover one ${round}`), await joinOne(a, `mover two ${round}`)];
      const phone = newPhone();
      const replies = await atOnce(NEW_MEMBERS, [], people.map((id) => () => call("PATCH", `/api/members/${id}`, { token: desk, body: { phone } })));
      assert.deepEqual(statuses(replies), [200, 400], said(replies));
      assert.equal((await sql("select 1 from members where gym_id = $1 and phone = $2", [a.gym.id, phone])).length, 1);
    }
  });

  it("the same phone number can join two gyms", async () => {
    const phone = newPhone();
    const replies = await atOnce(NEW_MEMBERS, [], [
      () => post("join", desk, { ...joinBody(a.gym, "alpha twin"), phone }),
      () => post("join", deskB, { ...joinBody(b.gym, "bravo twin"), phone }),
    ]);
    assert.deepEqual(statuses(replies), [200, 200], said(replies));
    assert.equal((await sql("select distinct gym_id from members where phone = $1", [phone])).length, 2);
  });

  it("two desks converting one lead make one member", async () => {
    for (const round of ROUNDS) {
      const lead = await call("POST", "/api/leads", { token: owner, body: newRecord("leads", a) });
      const leadId = lead.body.doc!.id;
      // Different phone numbers, so that only the lead can tell the two apart.
      const join = (token: string) => () => post("join", token, { ...joinBody(a.gym, `converted ${round}`), leadId });
      const replies = await atOnce(LEAD, [leadId], [join(desk), join(owner)]);
      assert.deepEqual(statuses(replies), [200, 409], said(replies));
      const made = await sql<{ id: string }>("select id from members where name = $1", [`converted ${round}`]);
      assert.equal(made.length, 1);
      const [row] = await sql<{ stage: string; member_id: string }>("select stage::text as stage, member_id from leads where id = $1", [leadId]);
      assert.deepEqual(row, { stage: "joined", member_id: made[0].id });
      assert.deepEqual([await countOf("memberships", made[0].id), await countOf("payments", made[0].id)], [1, 1]);
    }
    await receiptsAreWhole(a, "AL");
  });

  it("two refunds of one payment give the money back once", async () => {
    for (const round of ROUNDS) {
      const memberId = await joinOne(a, `refunded ${round}`);
      const paymentId = await firstPayment(memberId);
      const was = await snapshot(b.gym.id);
      const replies = await atOnce("select 1 from payments where id = $1 for update", [paymentId], [owner, manager].map((token) => () => post("refund", token, { paymentId })));
      const refunds = await sql<{ amount: number }>("select amount::int as amount from payments where refund_of_id = $1", [paymentId]);
      assert.deepEqual(refunds, [{ amount: -500 }], `round ${round}: ${said(replies)}`);
      assert.deepEqual(statuses(replies), [200, 409]);
      assert.deepEqual(await snapshot(b.gym.id), was);
    }
  });

  it("two renewals of one member follow each other, with no day in both", async () => {
    for (const round of ROUNDS) {
      const memberId = await joinOne(a, `renewer ${round}`);
      const renew = (token: string) => () => post("renew", token, { memberId, planId: a.gym.plans.month, paid: 1500, method: "upi" });
      const replies = await atOnce(MEMBER, [memberId], [renew(desk), renew(owner)]);
      assert.deepEqual(statuses(replies), [200, 200], said(replies));
      const second = addMonths(PLAN_END, 1);
      const third = addMonths(second, 1);
      const { terms, ends, due, amounts } = await stored(memberId);
      assert.deepEqual(terms.map((term) => [term.kind, term.starts_on, term.ends_on]), [
        ["new", today, PLAN_END],
        ["renewal", addDays(PLAN_END, 1), second],
        ["renewal", addDays(second, 1), third],
      ]);
      assert.deepEqual({ ends, due, amounts }, { ends: third, due: 1000, amounts: [500, 1500, 1500] });
    }
    await receiptsAreWhole(a, "AL");
  });

  it("a payment while an earlier one is given back: both count", async () => {
    for (const round of ROUNDS) {
      const memberId = await joinOne(a, `both ways ${round}`);
      const paymentId = await firstPayment(memberId);
      const replies = await atOnce(MEMBER, [memberId], inTurn(round, [
        () => post("payment", desk, { memberId, amount: 1000, method: "upi" }),
        () => post("refund", owner, { paymentId }),
      ]));
      assert.deepEqual(statuses(replies), [200, 200], said(replies));
      const { amounts, due } = await stored(memberId);
      // 1,500 less 500, less 1,000, and the 500 given back.
      assert.deepEqual({ amounts, due }, { amounts: [-500, 500, 1000], due: 500 });
    }
    await receiptsAreWhole(a, "AL");
  });

  it("a payment while the plan is refunded and ended: nothing is left owing, and no plan goes on", async () => {
    for (const round of ROUNDS) {
      const memberId = await joinOne(a, `ended ${round}`);
      const paymentId = await firstPayment(memberId);
      const replies = await atOnce(MEMBER, [memberId], inTurn(round, [
        () => post("payment", desk, { memberId, amount: 1000, method: "upi" }),
        () => post("refund", owner, { paymentId, endPlan: true }),
      ]));
      // Once the plan is ended nothing is due, so a payment that comes second is refused.
      const paidFirst = round % 2 === 1;
      assert.deepEqual(replies.map((r) => r.status), paidFirst ? [200, 200] : [200, 409], said(replies));
      const { amounts, due, ends, terms } = await stored(memberId);
      assert.deepEqual(amounts, paidFirst ? [-500, 500, 1000] : [-500, 500]);
      assert.deepEqual({ due, ends, cancelled: terms[0].cancelled_on }, { due: 0, ends: today, cancelled: today });
    }
  });

  it("a pause and a check-in: the plan is longer by exactly the days that stay paused", async () => {
    for (const round of ROUNDS) {
      const memberId = await joinOne(a, `pauser ${round}`);
      const replies = await atOnce(MEMBER, [memberId], inTurn(round, [
        () => post("pause", desk, { memberId, days: 7 }),
        () => post("check-in", trainer, { memberId }),
      ]));
      assert.deepEqual(statuses(replies), [200, 200], said(replies));
      const { pauses, ends } = await stored(memberId);
      const pausedDays = pauses.reduce((sum, pause) => sum + diffDays(pause.until, pause.from) + 1, 0);
      // A check-in ends a pause that began the same day. A pause after the check-in stands.
      assert.equal(pausedDays, round % 2 === 1 ? 0 : 7, JSON.stringify(pauses));
      assert.equal(ends, addDays(PLAN_END, pausedDays));
      assert.equal(await countOf("attendance", memberId), 1);
    }
  });

  it("a pause and a refund that ends the plan: the plan ends today, and so does any pause", async () => {
    for (const round of ROUNDS) {
      const memberId = await joinOne(a, `stopped ${round}`);
      const paymentId = await firstPayment(memberId);
      const replies = await atOnce(MEMBER, [memberId], inTurn(round, [
        () => post("pause", desk, { memberId, days: 7 }),
        () => post("refund", owner, { paymentId, endPlan: true }),
      ]));
      assert.ok(["200,200", "200,409"].includes(statuses(replies).join()), said(replies));
      const { pauses, ends, due, terms } = await stored(memberId);
      assert.deepEqual({ ends, due, cancelled: terms[0].cancelled_on }, { ends: today, due: 0, cancelled: today });
      assert.ok(pauses.every((pause) => pause.until <= today), JSON.stringify(pauses));
    }
  });

  it("two people noting that a member wants a pause pause the plan once", async () => {
    for (const round of ROUNDS) {
      const memberId = await joinOne(a, `asked ${round}`);
      const replies = await atOnce(MEMBER, [memberId], [trainer, desk].map((token) => () => post("outcome", token, { memberId, reply: "pause", pauseDays: 10 })));
      assert.deepEqual(statuses(replies), [200, 409], said(replies));
      const { pauses, ends } = await stored(memberId);
      assert.deepEqual(pauses, [{ from: today, until: addDays(today, 9) }]);
      assert.equal(ends, addDays(PLAN_END, 10));
    }
  });

  it("two different outcomes for one call: the last one stands, whole", async () => {
    for (const round of ROUNDS) {
      const memberId = await joinOne(a, `answered ${round}`);
      await actions.logContact(await contextAs(a.gym.users.trainer), { memberId, kind: "call", channel: "call" });
      const replies = await atOnce(MEMBER, [memberId], inTurn(round, [
        () => post("outcome", trainer, { memberId, reply: "coming" }),
        () => post("outcome", desk, { memberId, reply: "no-answer" }),
      ]));
      assert.deepEqual(statuses(replies), [200, 200], said(replies));
      const log = await sql<{ reply: string }>("select reply::text as reply from contacts where member_id = $1", [memberId]);
      assert.equal(log.length, 1);
      const { snoozed } = await stored(memberId);
      // "Coming" keeps them off the list for three days, "no answer" for today. Never one with the other's date.
      assert.equal(snoozed, log[0].reply === "coming" ? addDays(today, 3) : today, log[0].reply);
    }
  });

  // Payload saves an edit by writing back every field it read a moment before. So each edit below overlaps an action
  // that changes another field of the same record, and both changes have to be there afterwards.
  const edit = (slug: string, id: string, token: string, data: Record<string, unknown>) => call("PATCH", `/api/${slug}/${id}`, { token, body: data });
  const one = async (slug: string, id: string) => (await sql(`select * from ${slug} where id = $1`, [id]))[0];

  it("saving Gym settings during a payment leaves the receipt counter alone", async () => {
    for (const round of ROUNDS) {
      const memberId = await joinOne(a, `settings ${round}`);
      const address = `Street ${round}`;
      const replies = await atOnce(GYM, [a.gym.id], inTurn(round, [
        () => post("payment", desk, { memberId, amount: 100, method: "cash" }),
        () => edit("gyms", a.gym.id, owner, { address }),
      ]));
      assert.deepEqual(statuses(replies), [200, 200], said(replies));
      assert.equal((await one("gyms", a.gym.id)).address, address);
      await receiptsAreWhole(a, "AL");
      assert.equal((await post("payment", desk, { memberId, amount: 100, method: "cash" })).status, 200, "the next payment");
    }
  });

  for (const [how, path] of [["an edit", (id: string) => `/api/members/${id}`], ["a bulk edit", (id: string) => `/api/members?where[id][equals]=${id}`]] as const) {
    it(`${how} of a member during a renewal keeps the new end date`, async () => {
      for (const round of ROUNDS) {
        const memberId = await joinOne(a, `${how} ${round}`);
        const name = `${how} ${round} renamed`;
        const replies = await atOnce(MEMBER, [memberId], inTurn(round, [
          () => post("renew", desk, { memberId, planId: a.gym.plans.quarter, paid: 4000, method: "upi" }),
          () => call("PATCH", path(memberId), { token: owner, body: { name } }),
        ]));
        assert.deepEqual(statuses(replies), [200, 200], said(replies));
        const ends = addMonths(PLAN_END, 3);
        assert.equal((await one("members", memberId)).name, name);
        assert.deepEqual([(await stored(memberId)).ends, (await one("members", memberId)).plan_id], [ends, a.gym.plans.quarter]);
        // The next action counts from that date, so a wrong one would have moved the plan for good.
        assert.equal((await post("pause", desk, { memberId, days: 7 })).body.planEndsOn, addDays(ends, 7));
      }
    });
  }

  it("an edit of a member while their answer is noted keeps the answer's date", async () => {
    for (const round of ROUNDS) {
      const memberId = await joinOne(a, `noted ${round}`);
      await actions.logContact(await contextAs(a.gym.users.trainer), { memberId, kind: "call", channel: "call" });
      const replies = await atOnce(MEMBER, [memberId], inTurn(round, [
        () => post("outcome", trainer, { memberId, reply: "coming" }),
        () => edit("members", memberId, desk, { name: `noted ${round} renamed` }),
      ]));
      assert.deepEqual(statuses(replies), [200, 200], said(replies));
      assert.equal((await stored(memberId)).snoozed, addDays(today, 3));
    }
  });

  it("an edit of a lead while they join keeps them joined", async () => {
    for (const round of ROUNDS) {
      const leadId = (await call("POST", "/api/leads", { token: owner, body: newRecord("leads", a) })).body.doc!.id;
      const replies = await atOnce(LEAD, [leadId], inTurn(round, [
        () => post("join", desk, { ...joinBody(a.gym, `lead edit ${round}`), leadId }),
        () => edit("leads", leadId, owner, { note: `round ${round}` }),
      ]));
      assert.deepEqual(statuses(replies), [200, 200], said(replies));
      const lead = await one("leads", leadId);
      const [member] = await sql<{ id: string }>("select id from members where name = $1", [`lead edit ${round}`]);
      assert.deepEqual([lead.stage, lead.member_id, lead.note], ["joined", member.id, `round ${round}`]);
    }
  });

  for (const [how, path] of [["an edit", (id: string) => `/api/members/${id}`], ["a bulk edit", () => "/api/members?where[id][exists]=true"]] as const) {
    it(`${how} of members by a trainer, who may not, is refused without waiting for anybody`, async () => {
      const memberId = await joinOne(a, `not for trainers, ${how}`);
      let status = 0;
      const attempt = async () => void ({ status } = await call("PATCH", path(memberId), { token: trainer, body: { name: "x" } }));
      await assert.rejects(atOnce(MEMBER, [memberId], [attempt]), /Only 0 of 1 requests were waiting/);
      assert.equal(status, 403);
    });
  }

  it("two bulk edits of members both go through, also when somebody joins in between", async () => {
    const memberId = await joinOne(a, "both bulk edits");
    const [{ lowest }] = await sql<{ lowest: string }>("select min(id::text) as lowest from members where gym_id = $1", [a.gym.id]);
    // The first edit looks for the members and waits for one of them. Then somebody joins who comes before that one, so
    // the second edit takes the new member first. The first edit finds the new member too, once it goes on.
    const joinsFirst = `with late as (
        insert into members (id, gym_id, name, phone, trainer_id, joined_on)
        select '00000000-0000-4000-8000-000000000001', gym_id, 'both bulk edits, late', $2, trainer_id, joined_on from members where id = $1
        returning id)
      insert into members_training_days ("order", parent_id, value) select 1, id, '1' from late`;
    const bulk = (token: string, data: Record<string, unknown>) => call("PATCH", "/api/members?where[name][like]=both bulk edits", { token, body: data });
    const replies = await atOnce(MEMBER, [lowest], [
      () => bulk(owner, { under18: true }),
      async () => {
        await sql(joinsFirst, [memberId, newPhone()]);
        return bulk(manager, { messagesOk: false });
      },
    ]);
    assert.deepEqual(statuses(replies), [200, 200], said(replies));
    const saved = await sql("select under18, messages_ok from members where name like '%both bulk edits%'");
    assert.deepEqual(saved, [1, 2].map(() => ({ under18: true, messages_ok: false })));
  });

  it("everything that locks more than one row, all at once, finishes", async () => {
    for (const round of ROUNDS) {
      const [first, second] = [await joinOne(a, `crowd one ${round}`), await joinOne(a, `crowd two ${round}`)];
      const leadId = (await call("POST", "/api/leads", { token: owner, body: newRecord("leads", a) })).body.doc!.id;
      const paymentId = await firstPayment(first);
      const replies = await atOnce(GYM, [a.gym.id], inTurn(round, [
        () => post("payment", desk, { memberId: second, amount: 100, method: "cash" }),
        () => post("refund", owner, { paymentId }),
        () => post("join", desk, { ...joinBody(a.gym, `crowd three ${round}`), leadId }),
        () => edit("gyms", a.gym.id, owner, { address: `Crowd ${round}` }),
      ]));
      const more = await Promise.all([
        post("renew", desk, { memberId: first, planId: a.gym.plans.month, paid: 1500, method: "upi" }),
        call("PATCH", `/api/members?where[name][like]=crowd`, { token: owner, body: { under18: false } }),
        edit("leads", leadId, owner, { note: "crowd" }),
        post("check-in", trainer, { memberId: second }),
        edit("gyms", a.gym.id, owner, { address: `Crowd again ${round}` }),
        post("payment", desk, { memberId: second, amount: 100, method: "cash" }),
      ]);
      for (const reply of [...replies, ...more]) assert.equal(reply.status, 200, reply.text);
    }
    await receiptsAreWhole(a, "AL");
  });

  it("and after all of that, both gyms' books are in order", async () => {
    await receiptsAreWhole(a, "AL");
    await receiptsAreWhole(b, "BR");
    assert.deepEqual(await sql("select name, due_amount from members where due_amount < 0"), []);
    assert.deepEqual(await sql("select gym_id, phone from members group by 1, 2 having count(*) > 1"), []);
    const overlapping = await sql(
      `select one.member_id from memberships one join memberships two
         on two.member_id = one.member_id and two.id <> one.id and two.starts_on between one.starts_on and one.ends_on`,
    );
    assert.deepEqual(overlapping, []);

    // Working out every member's plan end, money due and last visit again changes nothing.
    const derived = () => sql("select id, plan_id, plan_ends_on, due_amount, last_visit_on from members order by id");
    const was = await derived();
    const db = await dbOf({ payload: await getTestPayload(), transactionID: undefined });
    for (const { gym } of [a, b]) await refreshMembers(db, gym.id, null);
    assert.ok(was.length > 50);
    assert.deepEqual(await derived(), was);
  });
});
