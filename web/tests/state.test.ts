// What the follow-up rules are told about a gym: loadGymState in src/server/state.ts, read from
// records made by the same server functions the screens use. The rules themselves are tested in
// src/lib/gym.test.ts.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { absenceOf, buildAttention } from "../src/lib/attention.ts";
import { addDays } from "../src/lib/dates.ts";
import { indiaDay } from "../src/lib/india.ts";
import type { Day, Member } from "../src/lib/types.ts";
import * as actions from "../src/server/actions.ts";
import { dbOf, type Db } from "../src/server/db.ts";
import { loadGymState, loadNames } from "../src/server/state.ts";
import { newPhone } from "./fixtures.ts";
import { call, contextAs, createGym, resetDatabase, shutdown, sql, type TestGym, tokenOf } from "./helpers.ts";

const noon = (day: Day) => new Date(`${day}T12:00:00+05:30`);

let db: Db;
let gym: TestGym;

before(async () => {
  const payload = await resetDatabase();
  db = await dbOf({ payload, transactionID: undefined });
  gym = await createGym(payload, "alpha");
});

after(shutdown);

/** Joins on this day for one month, paid in full, and trains every day of the week. */
async function join(name: string, day: Day, over: Record<string, unknown> = {}): Promise<string> {
  const body = { name, phone: newPhone(), planId: gym.plans.month, trainerId: gym.users.trainer.id, trainingDays: [0, 1, 2, 3, 4, 5, 6], messagesOk: true, paid: 1500, method: "cash" };
  return (await actions.join(await contextAs(gym.users.frontdesk, noon(day)), { ...body, ...over })).memberId;
}

const renew = async (memberId: string, day: Day, paid = 1500) =>
  actions.renew(await contextAs(gym.users.frontdesk, noon(day)), { memberId, planId: gym.plans.month, paid, method: "cash" });
const checkIn = async (memberId: string, day: Day) => actions.checkIn(await contextAs(gym.users.frontdesk, noon(day)), { memberId });

/** This member as the whole gym's list sees them, which must be the same as when they are loaded alone. */
async function memberOn(day: Day, memberId: string): Promise<Member> {
  const inList = (await loadGymState(db, gym.id, day)).members.find((m) => m.id === memberId);
  const [alone] = (await loadGymState(db, gym.id, day, memberId)).members;
  assert.ok(inList, "the member is loaded for the list");
  assert.deepEqual(alone, inList);
  return alone;
}

describe("the unbroken run of plans a member is on", () => {
  it("starts again after months without a plan, so that time is not time away", async () => {
    const memberId = await join("Came back", "2026-01-05"); // to 5 February
    await checkIn(memberId, "2026-01-20");
    await renew(memberId, "2026-06-01"); // to 1 July
    const member = await memberOn("2026-06-03", memberId);
    assert.equal(member.coveredFrom, "2026-06-01");
    // Not 134 days since 20 January.
    assert.deepEqual(absenceOf(member, "2026-06-03"), { daysAway: 3, missed: ["2026-06-01", "2026-06-02"], level: "missed" });
  });

  it("goes on when the next plan follows the last without a day between", async () => {
    const early = await join("Renewed early", "2026-01-05");
    await renew(early, "2026-01-20"); // 6 February to 5 March
    const nextDay = await join("Renewed the day after", "2026-01-05");
    await renew(nextDay, "2026-02-06");
    const twoDays = await join("Renewed two days after", "2026-01-05");
    await renew(twoDays, "2026-02-07");

    assert.equal((await memberOn("2026-02-10", early)).coveredFrom, "2026-01-05");
    assert.equal((await memberOn("2026-02-10", nextDay)).coveredFrom, "2026-01-05");
    assert.equal((await memberOn("2026-02-10", twoDays)).coveredFrom, "2026-02-07", "6 February had no plan");
  });

  it("does not go on through a renewal that was refunded before its first day", async () => {
    const memberId = await join("Changed their mind", "2026-01-05"); // to 5 February
    await renew(memberId, "2026-01-20"); // from 6 February
    const [{ id }] = await sql<{ id: string }>("select id from payments where member_id = $1 and kind = 'renewal'", [memberId]);
    await actions.refund(await contextAs(gym.users.owner, noon("2026-01-25")), { paymentId: id, endPlan: true });
    await renew(memberId, "2026-02-07");
    assert.equal((await memberOn("2026-02-10", memberId)).coveredFrom, "2026-02-07", "6 February had no plan");
  });

  it("somebody who simply stopped coming is still away since the last visit", async () => {
    const memberId = await join("Stopped", "2026-01-05", { planId: gym.plans.quarter, paid: 4000 });
    await checkIn(memberId, "2026-01-10");
    assert.equal(absenceOf(await memberOn("2026-02-10", memberId), "2026-02-10").daysAway, 31);
  });
});

describe("the day money has been due since", () => {
  it("is the day the oldest plan still owing was sold, not the day it starts or the member joined", async () => {
    const memberId = await join("Owes later", "2026-01-05");
    assert.equal((await memberOn("2026-01-06", memberId)).dueSince, undefined, "nothing is due");

    await renew(memberId, "2026-01-20", 500); // starts on 6 February
    await renew(memberId, "2026-02-25", 0); // starts on 6 March
    assert.equal((await memberOn("2026-03-01", memberId)).dueSince, "2026-01-20");
    // Seen yesterday, so money is the only thing to follow up.
    await checkIn(memberId, "2026-02-28");
    const items = buildAttention(await loadGymState(db, gym.id, "2026-03-01"), await loadNames(db, gym.id));
    const row = items.find((item) => item.subject.id === memberId);
    assert.deepEqual([row?.kind, row?.count], ["dues", 40], "40 days from 20 January to 1 March");

    const desk = await contextAs(gym.users.frontdesk, noon("2026-03-01"));
    await actions.takePayment(desk, { memberId, amount: 1000, method: "upi" });
    assert.equal((await memberOn("2026-03-02", memberId)).dueSince, "2026-02-25", "the older one is paid, so the next one counts");
    await actions.takePayment(desk, { memberId, amount: 1500, method: "upi" });
    assert.equal((await memberOn("2026-03-02", memberId)).dueSince, undefined);
  });

  it("does not count a plan that was refunded and ended", async () => {
    const memberId = await join("Refunded", "2026-01-05", { paid: 500 });
    assert.equal((await memberOn("2026-01-06", memberId)).dueSince, "2026-01-05");
    const [payment] = await sql<{ id: string }>("select id from payments where member_id = $1", [memberId]);
    await actions.refund(await contextAs(gym.users.owner, noon("2026-01-07")), { paymentId: payment.id, endPlan: true });
    assert.equal((await memberOn("2026-01-08", memberId)).dueSince, undefined);
  });
});

describe("a call nobody answered", () => {
  /** What is on the whole gym's list about this member on this day. */
  async function listed(memberId: string, day: Day): Promise<string[]> {
    const items = buildAttention(await loadGymState(db, gym.id, day), await loadNames(db, gym.id));
    return items.filter((item) => item.subject.id === memberId).map((item) => item.kind);
  }

  async function log(memberId: string, reply: "no-answer" | "call-me" | null): Promise<void> {
    const token = await tokenOf(gym.users.frontdesk);
    const steps: [string, Record<string, unknown>][] = [["contact", { memberId, kind: "call", channel: "call" }]];
    if (reply) steps.push(["outcome", { memberId, reply }]);
    for (const [path, body] of steps) {
      const sent = await call("POST", `/api/gym/${path}`, { token, body });
      assert.equal(sent.status, 200, sent.text);
    }
  }

  // The routes work on the real day. Last seen 12 days ago, so the step is "call" today and tomorrow.
  const today = indiaDay();
  const tomorrow = addDays(today, 1);

  async function awayFor12Days(name: string): Promise<string> {
    const memberId = await join(name, addDays(today, -30), { planId: gym.plans.quarter, paid: 4000 });
    await checkIn(memberId, addDays(today, -12));
    assert.deepEqual(await listed(memberId, today), ["call"]);
    return memberId;
  }

  it("takes the member off today's list, and puts them back tomorrow at the same step", async () => {
    const memberId = await awayFor12Days("Did not pick up");
    await log(memberId, "no-answer");
    assert.deepEqual(await listed(memberId, today), []);
    assert.deepEqual(await listed(memberId, tomorrow), ["call"]);
    assert.deepEqual(await sql("select kind::text as kind, channel::text as channel, reply::text as reply, day from contacts where member_id = $1", [memberId]), [
      { kind: "call", channel: "call", reply: "no-answer", day: today },
    ]);
  });

  it("a second try the next day works the same way", async () => {
    const memberId = await awayFor12Days("Tried twice");
    await log(memberId, "no-answer");
    const nextDay = await contextAs(gym.users.frontdesk, noon(tomorrow));
    await actions.logContact(nextDay, { memberId, kind: "call", channel: "call" });
    await actions.recordOutcome(nextDay, { memberId, reply: "no-answer" });
    assert.deepEqual(await listed(memberId, tomorrow), []);
    assert.deepEqual(await listed(memberId, addDays(today, 2)), ["call"]);
  });

  it("a call logged with no outcome settles the step, so they stay off the list tomorrow", async () => {
    const memberId = await awayFor12Days("No outcome");
    await log(memberId, null);
    assert.deepEqual(await listed(memberId, today), []);
    assert.deepEqual(await listed(memberId, tomorrow), []);
  });
});

describe("agreeing to messages", () => {
  const noted = async (memberId: string) => (await sql<{ messages_ok: boolean | null }>("select messages_ok from members where id = $1", [memberId]))[0].messages_ok;

  it("counts only when somebody said yes", async () => {
    const day = "2026-08-03";
    const yes = await join("Said yes", day);
    const no = await join("Said no", day, { messagesOk: false });
    const unasked = await join("Was not asked", day, { messagesOk: undefined });
    const words = await join("Yes in words", day, { messagesOk: "yes" });
    assert.deepEqual([await noted(yes), await noted(no), await noted(unasked), await noted(words)], [true, false, false, false]);
    // Three days later all four have missed their training days. Only one of them may be followed up.
    const later = "2026-08-06";
    const items = buildAttention(await loadGymState(db, gym.id, later), await loadNames(db, gym.id)).filter((item) => item.kind === "missed");
    assert.deepEqual(items.map((item) => item.name), ["Said yes"]);
  });

  const KINDS = ["missed", "week", "call", "manager", "expiry", "dues", "task", "enquiry", "other"];
  const ABSENCE = KINDS.slice(0, 4);
  const PEOPLE = [
    { who: "an adult who agreed", messagesOk: true, under18: false },
    { who: "an adult who did not agree", messagesOk: false, under18: false },
    { who: "an under-18 whose parent agreed", messagesOk: true, under18: true },
    { who: "an under-18 whose parent did not agree", messagesOk: false, under18: true },
  ];
  for (const { who, messagesOk, under18 } of PEOPLE) {
    it(`${who}: the server logs only the messages and calls they may get`, async () => {
      const memberId = await join(who, indiaDay(), { messagesOk, under18 });
      const token = await tokenOf(gym.users.frontdesk);
      const logged = async () => (await sql("select 1 from contacts where member_id = $1", [memberId])).length;
      for (const channel of ["message", "call"]) {
        for (const kind of KINDS) {
          const because = channel === "message" && !messagesOk ? /has not agreed to messages/ : under18 && ABSENCE.includes(kind) ? /Under 18: no follow-ups about missed days/ : null;
          const was = await logged();
          const reply = await call("POST", "/api/gym/contact", { token, body: { memberId, kind, channel } });
          assert.equal(reply.status, because ? 409 : 200, `${kind} ${channel}: ${reply.text}`);
          if (because) assert.match(reply.body.error!, because);
          assert.equal(await logged(), because ? was : was + 1, `${kind} ${channel}`);
        }
      }
    });
  }

  it("is not got round through the lead they once were", async () => {
    const token = await tokenOf(gym.users.frontdesk);
    const phone = newPhone();
    const made = await call("POST", "/api/leads", { token, body: { name: "Was a lead", phone, source: "website" } });
    const leadId = made.body.doc!.id;
    const write = (channel: string) => call("POST", "/api/gym/contact", { token, body: { leadId, kind: "enquiry", channel } });
    assert.equal((await write("message")).status, 200, "a lead wrote to the gym first");
    await join("Was a lead", indiaDay(), { phone, leadId, messagesOk: false });
    const refused = await write("message");
    assert.equal(refused.status, 409, refused.text);
    assert.match(refused.body.error!, /has joined/);
    assert.equal((await write("call")).status, 200);
    assert.equal((await sql("select 1 from contacts where lead_id = $1", [leadId])).length, 2);
  });

  it("is never left open, and is no for a member made without it", async () => {
    const memberId = await join("Emptied", "2026-08-03");
    const desk = await tokenOf(gym.users.frontdesk);
    for (const messagesOk of [null, 1, "yes"]) {
      const reply = await call("PATCH", `/api/members/${memberId}`, { token: desk, body: { messagesOk } });
      assert.equal(reply.status, 400, `${messagesOk}: ${reply.text}`);
    }
    assert.equal(await noted(memberId), true);
    await assert.rejects(sql("update members set messages_ok = null where id = $1", [memberId]), /not-null/);
    const [made] = await sql<{ messages_ok: boolean }>(
      "insert into members (gym_id, name, phone, trainer_id, joined_on) select gym_id, 'Imported', '5550999999', trainer_id, joined_on from members where id = $1 returning messages_ok",
      [memberId],
    );
    assert.equal(made.messages_ok, false);
  });
});
