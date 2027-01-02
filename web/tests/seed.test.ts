import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import type { Payload } from "payload";
import { absenceOf, buildAttention, cameBack, isPaused, waitingForReply, type AttentionItem } from "../src/lib/attention.ts";
import { addDays, diffDays, weekdayOf } from "../src/lib/dates.ts";
import { streakOf } from "../src/lib/streak.ts";
import type { Day, GymState, Member } from "../src/lib/types.ts";
import { seedDemo } from "../src/seed/run.ts";
import { dbOf } from "../src/server/db.ts";
import { loadGymState, loadNames } from "../src/server/state.ts";
import { SLUGS } from "./fixtures.ts";
import { againstTheRules } from "./followUpReplay.ts";
import { call, login, resetDatabase, shutdown, sql } from "./helpers.ts";
import { RULES } from "./seedRules.ts";

// The demo data: every row could have been written by the app, Payload can read all of it,
// two runs give the same data, and the people the demo needs are where it needs them.

const PASSWORD = "seed-test-password";
Object.assign(process.env, {
  DEMO_OWNER_EMAIL: "owner@northline.test",
  DEMO_OWNER_PASSWORD: PASSWORD,
  DEMO_MANAGER_PASSWORD: PASSWORD,
  DEMO_TRAINER_PASSWORD: PASSWORD,
  DEMO_FRONTDESK_PASSWORD: PASSWORD,
  DEMO_OTHER_GYM_PASSWORD: PASSWORD,
});

const TODAY = "2027-01-02";
/** The day after Diwali on a Sunday and on a Friday, New Year's Day, the next days, a month's end after a shorter month, a leap day and a year's end. */
const OTHER_DAYS = [
  "2026-11-09", "2027-10-30", "2027-01-01", "2027-01-03", "2027-01-05", "2027-01-09", "2027-02-01", "2027-02-28", "2027-03-31", "2027-12-31",
  "2028-02-29",
];

/** Diwali, Dussehra, Ganesh Chaturthi, Holi, Independence Day, Christmas and New Year's Day, from 2026 to February 2028. */
const FESTIVALS = [
  "2026-01-01", "2026-03-04", "2026-08-15", "2026-09-14", "2026-10-20", "2026-11-08", "2026-12-25",
  "2027-01-01", "2027-03-22", "2027-08-15", "2027-09-04", "2027-10-09", "2027-10-29", "2027-12-25", "2028-01-01",
];

/** Who stands at each step of the ladder in src/lib/attention.ts, and who should act. */
const ON_THE_LIST: { name: string; kind: AttentionItem["kind"]; step?: string; weight: number; who: string; channel?: "call" }[] = [
  { name: "Divya Ramesh", kind: "missed", weight: 10, who: "Meera" },
  { name: "Farhan Sheikh", kind: "week", weight: 15, who: "Vikram" },
  { name: "Sneha Pillai", kind: "call", weight: 20, who: "Front desk", channel: "call" },
  { name: "Karthik Varma", kind: "manager", weight: 25, who: "Owner", channel: "call" },
  { name: "Manoj Patil", kind: "task", weight: 20, who: "Vikram", channel: "call" },
  { name: "Ritu Agarwal", kind: "expiry", step: "7", weight: 10, who: "Front desk" },
  { name: "Priya Gupta", kind: "expiry", step: "3", weight: 10, who: "Front desk" },
  { name: "Joseph Mathew", kind: "expiry", step: "3", weight: 10, who: "Front desk" },
  { name: "Sameer Khanna", kind: "expiry", step: "0", weight: 15, who: "Front desk" },
  { name: "Imran Hussain", kind: "expiry", step: "after", weight: 15, who: "Front desk" },
  { name: "Anjali Chopra", kind: "dues", weight: 10, who: "Front desk" },
  { name: "Tanvi Mehta", kind: "enquiry", weight: 10, who: "Front desk" },
  { name: "Gokul Raj", kind: "enquiry", weight: 15, who: "Front desk" },
  { name: "Asha Kulkarni", kind: "enquiry", weight: 10, who: "Front desk" },
];

/** Who must not be on the list, and the reason, which has to hold as well. */
const OFF_THE_LIST: { name: string; because: (member: Member, state: GymState) => boolean }[] = [
  { name: "Nikhil Das", because: (m, { today }) => m.under18 && m.messagesOk && absenceOf(m, today).level === "call" },
  { name: "Lakshmi Menon", because: (m, { today }) => isPaused(m, today) && m.visits.at(-1)! < today },
  { name: "Nandini Bose", because: (m, state) => waitingForReply(state).includes(m) && absenceOf(m, state.today).level === "week" },
  { name: "Vivek Joshi", because: (m) => m.contacts.some((c) => c.reply === "coming" && m.visits.some((day) => day > c.day)) },
  { name: "Deepa Lal", because: (m, { today }) => streakOf(m, today).weeks >= 20 },
  { name: "Arjun Nair", because: (m, { today }) => absenceOf(m, today).daysAway === 2 && absenceOf(m, today).level === null },
];

let payload: Payload;

async function gymId(name = "Northline Fitness"): Promise<string> {
  return (await sql<{ id: string }>("select id from gyms where name = $1", [name]))[0].id;
}

async function brokenRules(today: Day): Promise<string[]> {
  const broken: string[] = [];
  for (const [rule, query] of Object.entries(RULES)) {
    const found = await sql(query, query.includes("$1") ? [today] : []);
    if (found.length > 0) broken.push(`${rule}: ${found.length}, such as ${JSON.stringify(found[0])}`);
  }
  return broken;
}

/** Everybody named above who is not where they should be on this day. */
async function misplaced(today: Day): Promise<string[]> {
  const db = await dbOf({ payload, transactionID: undefined });
  const id = await gymId();
  const state = await loadGymState(db, id, today);
  const items = buildAttention(state, await loadNames(db, id));
  const wrong: string[] = [];

  for (const { name, channel = "message", who, ...expected } of ON_THE_LIST) {
    const found = items.filter((item) => item.name === name);
    const seen = found.map(({ kind, step, weight, channel, who }) => ({ kind, step, weight, channel, who: who.name }));
    const wanted = { step: undefined, ...expected, channel, who };
    if (found.length !== 1 || Object.entries(wanted).some(([key, value]) => seen[0][key as keyof typeof wanted] !== value)) {
      wrong.push(`${name} should be ${JSON.stringify(wanted)} but is ${JSON.stringify(seen)}`);
    }
  }
  for (const { name, because } of OFF_THE_LIST) {
    const member = state.members.find((m) => m.name === name);
    if (!member || !because(member, state)) wrong.push(`${name} is not in the situation they are there to show`);
    if (items.some((item) => item.name === name)) wrong.push(`${name} should not be on the list`);
  }
  // A front desk can work through this many in a day.
  if (items.length < 20 || items.length > 50) wrong.push(`${items.length} people on the list`);
  return wrong;
}

/** What somebody who runs a gym would not believe about this day's data. */
async function unbelievable(today: Day): Promise<string[]> {
  const id = await gymId();
  const odd: string[] = [];
  const visits = await sql<{ day: Day; n: number }>("select day, count(*)::int as n from attendance where gym_id = $1 group by day", [id]);
  const count = new Map(visits.map(({ day, n }) => [day, n]));
  const came = (days: Day[]) => days.reduce((sum, day) => sum + (count.get(day) ?? 0), 0) / days.length;
  const daysBack = (from: number, to: number) => Array.from({ length: from - to + 1 }, (_, i) => addDays(today, i - from));

  // Festivals are quiet, set against the same weekday in the weeks around them. The last week is left out: the seed keeps
  // those days fuller, so that nobody crowds today's list for skipping a festival.
  const kept = FESTIVALS.filter((day) => day >= addDays(today, -330) && day < addDays(today, -7));
  const usual = (day: Day) =>
    came([-21, -14, -7, 7, 14, 21].map((n) => addDays(day, n)).filter((other) => other < today && !FESTIVALS.includes(other)));
  const share = came(kept) / (kept.reduce((sum, day) => sum + usual(day), 0) / kept.length);
  if (share > 0.7) odd.push(`festivals had ${Math.round(share * 100)}% of the usual check-ins`);

  // Monday is the busiest day, and it goes down from there.
  const [, ...week] = [0, 1, 2, 3, 4, 5, 6].map((weekday) => came(daysBack(364, 1).filter((day) => weekdayOf(day) === weekday)));
  if (week.some((n, i) => i > 0 && n >= week[0])) odd.push(`Monday is not the busiest day: ${week.map(Math.round)}`);
  if (week.some((n, i) => i > 0 && n > week[i - 1] * 1.1)) odd.push(`the week does not slow down from Monday to Saturday: ${week.map(Math.round)}`);

  const db = await dbOf({ payload, transactionID: undefined });
  const state = await loadGymState(db, id, today);
  const { contacted, returned } = cameBack(state);
  if (returned / contacted < 0.55 || returned / contacted > 0.7) odd.push(`${returned} of ${contacted} came back after a follow-up`);

  // Money is owed for weeks, not for months, unless somebody stopped coming.
  const owing = state.members.filter((m) => m.dueAmount > 0).map((m) => ({ ...m, age: diffDays(today, m.dueSince!), away: diffDays(today, m.visits.at(-1) ?? m.startedOn) }));
  if (owing.length < 10 || owing.length > 20) odd.push(`${owing.length} members owe money`);
  const old = owing.filter((m) => m.age >= 60);
  if (old.length > 2) odd.push(`${old.length} members have owed for 60 days or more`);
  for (const m of old) if (m.away < 14) odd.push(`${m.name} has owed for ${m.age} days and trained ${m.away} days ago`);

  // Most of the revenue has a lead source, walk-ins are not nearly all of it, and a friend of a member is worth
  // more than somebody from Instagram. Between a quarter and half of the enquiries join.
  for (const [days, least, most] of [[30, 0.1, 0.3], [90, 0.1, 0.3], [365, 0.15, 0.25]]) {
    const from = addDays(today, 1 - days);
    const found = await sql<{ source: string; members: number; revenue: number }>(
      `select coalesce(l.source::text, 'none') as source, count(distinct p.member_id)::int as members, sum(p.amount)::int as revenue
       from payments p left join leads l on l.member_id = p.member_id
       where p.gym_id = $1 and (p.paid_at at time zone 'Asia/Kolkata')::date >= $2::date group by 1`, [id, from]);
    const revenue = (source: string) => found.find((row) => row.source === source)?.revenue ?? 0;
    const each = (source: string) => revenue(source) / (found.find((row) => row.source === source)?.members ?? 1);
    const total = found.reduce((sum, row) => sum + row.revenue, 0);
    const none = revenue("none") / total;
    if (none < least || none > most) odd.push(`${Math.round(none * 100)}% of the revenue of ${days} days has no lead source`);
    if (revenue("walk-in") / total > 0.35) odd.push(`${Math.round((revenue("walk-in") / total) * 100)}% of the revenue of ${days} days is from walk-ins`);
    if (days === 30) continue;

    const [{ asked, joined }] = await sql<{ asked: number; joined: number }>(
      `select count(*)::int as asked, (count(*) filter (where stage = 'joined'))::int as joined from leads where gym_id = $1 and enquired_on >= $2`, [id, from]);
    if (joined / asked < 0.25 || joined / asked > 0.45) odd.push(`${joined} of ${asked} leads of ${days} days joined`);
    if (days < 365) continue;
    if (each("referral") < each("instagram") * 1.1) odd.push("a referral is not worth more than somebody from Instagram");
    const others = Math.max(...["instagram", "google", "website", "phone"].map(revenue));
    if (Math.min(revenue("walk-in"), revenue("referral")) < others) odd.push("walk-ins and referrals do not bring in the most");
  }
  return odd;
}

/**
 * Every stored row as text, table by table. Payload makes the ids of gyms, staff and plans, and
 * the password salts, anew on each run, so those ids are read as names and the salts left out.
 */
async function dump(): Promise<Record<string, string[]>> {
  const made = await sql<{ id: string; name: string }>(
    `select id, name from gyms union all select id, email from users
     union all select p.id, g.name || ' ' || p.name from plans p join gyms g on g.id = p.gym_id`,
  );
  const names = new Map(made.map(({ id, name }) => [id, name]));
  const tables: Record<string, string[]> = {};
  for (const table of [...SLUGS, "members_training_days"]) {
    const found = await sql(`select * from ${table}`);
    tables[table] = found
      .map((row) => JSON.stringify({ ...row, salt: undefined, hash: undefined }, (_, value) => names.get(value) ?? value))
      .sort();
  }
  return tables;
}

before(async () => {
  payload = await resetDatabase();
  // The seed announces each run.
  console.log = () => {};
  await seedDemo(payload, TODAY);
});

after(shutdown);

describe("the demo data", () => {
  it("is as big as the demo needs, with a small second gym that shares numbers with the first", async () => {
    const [size] = await sql<Record<string, number>>(
      `select (select count(*)::int from members where gym_id = $1) as members,
              (select count(*)::int from leads where gym_id = $1) as leads,
              (select count(*)::int from payments where gym_id = $1 and amount < 0) as refunds,
              (select count(*)::int from members where gym_id = $2) as others,
              (select count(*)::int from members a join members b on b.phone = a.phone where a.gym_id = $1 and b.gym_id = $2) as shared,
              (select count(*)::int from payments a join payments b
                 on split_part(b.receipt_number, '-', 2) = split_part(a.receipt_number, '-', 2)
               where a.gym_id = $1 and b.gym_id = $2) as receipts`,
      [await gymId(), await gymId("Southside Strength")],
    );
    assert.ok(size.members >= 250 && size.members <= 300, `${size.members} members`);
    assert.ok(size.leads >= 400, `${size.leads} leads`);
    assert.ok(size.refunds >= 2, `${size.refunds} refunds`);
    assert.ok(size.others >= 3 && size.others <= 20, `${size.others} members in the second gym`);
    assert.ok(size.shared >= 2, `${size.shared} phone numbers in both gyms`);
    assert.ok(size.receipts >= 5, `${size.receipts} receipt numbers in both gyms`);

    const missing = await sql(
      `select 'method ' || m as missing from unnest(enum_range(null::enum_payments_method)) m where not exists (select 1 from payments where method = m and gym_id = $1)
       union all select 'source ' || s from unnest(enum_range(null::enum_leads_source)) s where not exists (select 1 from leads where source = s and gym_id = $1)
       union all select 'stage ' || s from unnest(enum_range(null::enum_leads_stage)) s where not exists (select 1 from leads where stage = s and gym_id = $1)`,
      [await gymId()],
    );
    assert.deepEqual(missing, [], "every payment method, lead source and lead stage is in use");
  });

  it("holds every rule the app keeps", async () => {
    assert.deepEqual(await brokenRules(TODAY), []);
  });

  it("followed people up as the rules say, every time", async () => {
    const { checked, wrong } = await againstTheRules();
    assert.ok(checked > 500, `${checked} follow-ups about missed days`);
    assert.deepEqual(wrong, []);
  });

  it("looks like a gym to somebody who runs one", async () => {
    assert.deepEqual(await unbelievable(TODAY), []);
  });

  it("has somebody at every step of the follow-up ladder, and leaves the right people alone", async () => {
    assert.deepEqual(await misplaced(TODAY), []);
  });

  it("is the same on every run", async () => {
    const first = await dump();
    await seedDemo(payload, TODAY);
    const second = await dump();
    for (const table of Object.keys(first)) {
      assert.ok(first[table].length > 0, `${table} is empty`);
      assert.equal(second[table].length, first[table].length, `${table} has as many rows`);
      assert.equal(second[table].find((row, i) => row !== first[table][i]), undefined, `a row of ${table} changed`);
    }
  });

  it("can be read through the API, every record of both gyms", async () => {
    for (const [email, gym] of [["owner@northline.test", "Northline Fitness"], ["owner@southside.test", "Southside Strength"]]) {
      const token = await login(email, PASSWORD);
      const id = await gymId(gym);
      for (const slug of SLUGS) {
        const [{ n }] = await sql<{ n: number }>(`select count(*)::int as n from ${slug} where ${slug === "gyms" ? "id" : "gym_id"} = $1`, [id]);
        const seen = new Set<string>();
        for (let page = 1, more = true; more; page += 1) {
          const { status, body, text } = await call("GET", `/api/${slug}?depth=1&limit=3000&page=${page}`, { token });
          assert.equal(status, 200, `${gym} ${slug}: ${text.slice(0, 300)}`);
          assert.equal(body.totalDocs, n, `${gym} ${slug}`);
          for (const doc of body.docs ?? []) seen.add(doc.id);
          more = body.hasNextPage === true;
        }
        assert.equal(seen.size, n, `${gym} ${slug}`);
        for (const one of [...seen].slice(0, 3)) {
          const { status, body } = await call("GET", `/api/${slug}/${one}?depth=2`, { token });
          assert.deepEqual([status, body.id], [200, one], `${gym} ${slug}`);
        }
      }
    }
  });

  for (const day of OTHER_DAYS) {
    it(`holds on ${day} as well`, async () => {
      await seedDemo(payload, day);
      assert.deepEqual(await brokenRules(day), []);
      assert.deepEqual(await misplaced(day), []);
      assert.deepEqual((await againstTheRules()).wrong, []);
      assert.deepEqual(await unbelievable(day), []);
    });
  }
});

describe("the guard", () => {
  it("refuses a database with another name before changing anything", async () => {
    const asked: unknown[] = [];
    const elsewhere = {
      db: {
        drizzle: {
          execute: async (query: unknown) => {
            asked.push(query);
            return { rows: [{ name: "gym_production" }] };
          },
        },
      },
    } as unknown as Payload;
    await assert.rejects(seedDemo(elsewhere, TODAY), /Refusing to touch database "gym_production"/);
    assert.equal(asked.length, 1, "it only asked for the database's name");
  });

  it("refuses an empty password and the one printed in .env.example, and keeps the data it has", async () => {
    const printed = [...readFileSync(new URL("../.env.example", import.meta.url), "utf8").matchAll(/^(DEMO_\w+_PASSWORD)=(.*)$/gm)];
    assert.equal(printed.length, 5);
    const was = await sql("select id from users order by id");
    for (const [, name, placeholder] of printed) {
      for (const value of ["", placeholder]) {
        const own = process.env[name];
        process.env[name] = value;
        try {
          await assert.rejects(seedDemo(payload, TODAY), (error: Error) => error.message.includes(name) && !(value && error.message.includes(value)));
        } finally {
          process.env[name] = own;
        }
      }
    }
    assert.deepEqual(await sql("select id from users order by id"), was);
  });
});
