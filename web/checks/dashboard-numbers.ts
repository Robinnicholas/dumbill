import { getPayload, type Endpoint, type PayloadRequest } from "payload";
import config from "../src/payload.config.ts";
import type { Role } from "../src/access/gym.ts";
import { addDays } from "../src/lib/dates.ts";
import { indiaDay } from "../src/lib/india.ts";
import { assertDemoDatabase, dbOf, rows, sql, type Db } from "../src/server/db.ts";
import { exportEndpoints } from "../src/server/exports.ts";
import { parseFilters, previousPeriod, type Filters } from "../src/server/filters.ts";
import * as reports from "../src/server/reports.ts";
import { buildCases, loadGym, type Case, type Gym } from "./cases.ts";
import * as own from "./independent.ts";

// Checks every dashboard number against a second set of SQL (independent.ts).
//
//   node --env-file=.env checks/dashboard-numbers.ts
//
// Prints one line per number per case: the dashboard's value, this check's value, and OK or DIFFERENT.
// Ends with exit code 1 if anything differs. It only reads, in one read-only snapshot, so other people
// can keep working in the same database.

type Values = Record<string, string | number | null>;

let compared = 0;
let notZero = 0;
const differences: string[] = [];

function compare(caseName: string, what: string, dashboard: Values, check: Values): void {
  const keys = new Set([...Object.keys(dashboard), ...Object.keys(check)]);
  const wrong = [...keys].filter((key) => dashboard[key] !== check[key]);
  compared += keys.size;
  notZero += Object.values(check).filter((value) => value !== 0).length;
  const line = `${caseName} | ${what} | ${brief(dashboard)} | ${brief(check)}`;
  console.log(`${wrong.length > 0 ? "DIFFERENT" : "OK       "} ${line}`);
  for (const key of wrong) {
    const detail = `${key}: dashboard ${dashboard[key] ?? "nothing"}, check ${check[key] ?? "nothing"}`;
    console.log(`            ${detail}`);
    differences.push(`${caseName} | ${what} | ${detail}`);
  }
}

/** All the values when there are few, otherwise how many there are and what they add up to. */
function brief(values: Values): string {
  const entries = Object.entries(values);
  if (entries.length === 0) return "nothing";
  if (entries.length <= 6) return entries.map(([key, value]) => `${key} ${value}`).join(", ");
  const total = entries.reduce((sum, [, value]) => sum + (typeof value === "number" ? value : 0), 0);
  return `${entries.length} values, adding up to ${total}`;
}

/** Turns rows into named values. Two rows with the same name would hide one another, so that is an error. */
function named<T>(list: T[], name: (row: T) => string, value: (row: T) => Values): Values {
  const values: Values = {};
  for (const row of list) {
    for (const [key, number] of Object.entries(value(row))) {
      const full = `${name(row)} ${key}`.trim();
      if (full in values) throw new Error(`"${full}" came back twice`);
      values[full] = number;
    }
  }
  return values;
}

const beside = (now: number, before: number): Values => ({ period: now, before });

async function checkCase(db: Db, c: Case, today: string): Promise<void> {
  const filters = parseFilters(c.params, today);
  const { range, plan, trainer, source, method } = c.params;
  const now: own.Scope = { gym: c.gym.id, today, from: c.from, to: c.to, range, plan, trainer, source, method };
  const past: own.Scope = { ...now, ...(await own.previous(db, now)) };
  const say = (what: string, dashboard: Values, check: Values) => compare(c.name, what, dashboard, check);

  const period = (p: { from: string; to: string }): Values => ({ from: p.from, to: p.to });
  say("period", period(filters), period(now));
  say("previous period", period(previousPeriod(filters)), period(past));

  const people = await reports.peopleNumbers(db, c.gym.id, filters, today);
  const money = await reports.moneyNumbers(db, c.gym.id, filters);

  const [paid, paidBefore] = [await own.paymentRows(db, now), await own.paymentRows(db, past)];
  say("revenue collected", beside(money.revenue.current, money.revenue.previous), beside(await own.revenue(db, now), await own.revenue(db, past)));
  say("payments behind it", beside(money.payments.current, money.payments.previous), beside(paid.count, paidBefore.count));
  say("money due", { ...money.moneyDue }, { ...(await own.moneyDue(db, now)) });
  say("active members", beside(people.activeMembers.current, people.activeMembers.previous), beside(await own.activeMembers(db, now), await own.activeMembers(db, past)));
  say("new members", beside(people.newMembers.current, people.newMembers.previous), beside(await own.newMembers(db, now), await own.newMembers(db, past)));

  const [funnel, funnelBefore] = [await own.leadFunnel(db, now), await own.leadFunnel(db, past)];
  say("leads", beside(people.leads.current, people.leads.previous), beside(funnel.enquired, funnelBefore.enquired));
  const conversion = ({ leads, joined }: { leads: number; joined: number }): Values => ({ leads, joined });
  say("conversion", conversion(people.conversion.current), conversion({ leads: funnel.enquired, joined: funnel.joined }));
  say("conversion before", conversion(people.conversion.previous), conversion({ leads: funnelBefore.enquired, joined: funnelBefore.joined }));
  say("renewal rate", { ...people.renewal.current }, { ...(await own.renewals(db, now)) });
  say("renewal rate before", { ...people.renewal.previous }, { ...(await own.renewals(db, past)) });
  say("plans ending", { in7: people.endingIn7, in30: people.endingIn30 }, { ...(await own.plansEnding(db, now)) });

  // Every step is compared, empty ones too, so a missing, extra or wrongly cut step shows up here.
  const size = { steps: await own.stepSize(db, now) };
  const revenue = await reports.revenueOverTime(db, c.gym.id, filters);
  const kinds = (p: { new: number; renewal: number; other: number }): Values => ({ new: p.new, renewal: p.renewal, other: p.other });
  say("revenue over time", { steps: revenue.bucket, ...named(revenue.points, (p) => p.start, kinds) }, { ...size, ...named(await own.revenueOverTime(db, now), (p) => p.firstDay, kinds) });
  const flow = await reports.joinedAndLapsed(db, c.gym.id, filters, today);
  const moves = (p: { joined: number; lapsed: number }): Values => ({ joined: p.joined, lapsed: p.lapsed });
  say("members joined and lapsed", { steps: flow.bucket, ...named(flow.points, (p) => p.start, moves) }, { ...size, ...named(await own.joinedAgainstLapsed(db, now), (p) => p.firstDay, moves) });

  const amount = (row: { amount: number }): Values => ({ "": row.amount });
  const plans = await own.revenueByPlan(db, now);
  const byId = (row: { planId: string | null }) => row.planId ?? "no plan";
  const planNames = (list: { planId: string | null; plan: string; amount: number }[]) => named(list, byId, (r) => ({ name: r.plan, amount: r.amount }));
  say("revenue by plan", planNames(await reports.revenueByPlan(db, c.gym.id, filters)), planNames(plans));
  say("revenue by method", named(await reports.revenueByMethod(db, c.gym.id, filters), (r) => r.method, amount), named(await own.revenueByMethod(db, now), (r) => r.method, amount));
  const sources = await reports.revenueBySource(db, c.gym.id, filters);
  const group = (r: { source: string | null }) => r.source ?? "not recorded";
  const payers = (r: { amount: number; members: number }): Values => ({ amount: r.amount, members: r.members });
  say("revenue by lead source", named(sources, group, payers), named(await own.revenueBySource(db, now), group, payers));
  say("revenue by lead source, added up", { revenue: sources.reduce((sum, r) => sum + r.amount, 0) }, { revenue: money.revenue.current });
  say("lead funnel", { ...(await reports.leadFunnel(db, c.gym.id, filters)) }, { ...funnel });
  say("leads by source", named(await reports.leadsBySource(db, c.gym.id, filters), (r) => r.source, conversion), named(await own.leadsBySource(db, now), (r) => r.source, conversion));
  const visits = (row: { visits: number }): Values => ({ "": row.visits });
  const cell = (row: { weekday: number; hour: number }) => `weekday ${row.weekday} hour ${row.hour}`;
  say("busy hours", named(await reports.busyHours(db, c.gym.id, filters), cell, visits), named(await own.busyHours(db, now), cell, visits));

  const { memberIds, worth, days } = await reports.notVisiting(db, c.gym.id, filters, today);
  say("paying but not coming", { days, members: memberIds.length, worth }, { days: 14, ...(await own.notVisiting(db, now)) });
  const ending = await reports.endingWorth(db, c.gym.id, filters, today);
  say("worth of plans ending in 30 days", { ...ending }, { ...(await own.endingWorth(db, now)) });
  say("worth of plans ending, members", { members: ending.members }, { members: people.endingIn30 });
  say("old money due", { ...(await reports.oldMoneyDue(db, c.gym.id, filters, today)) }, { ...(await own.oldMoneyDue(db, now)) });
  const trainers = (list: { trainerId: string; trainer: string; ended: number; renewed: number }[]) =>
    named(list, (r) => r.trainerId, (r) => ({ name: r.trainer, ended: r.ended, renewed: r.renewed }));
  say("renewal by trainer", trainers(await reports.renewalByTrainer(db, c.gym.id, filters, today)), trainers(await own.renewalByTrainer(db, now)));
  say("first day on record", { day: await reports.firstDayOnRecord(db, c.gym.id) }, { day: await own.firstDayOnRecord(db, now) });

  const paymentRows = await reports.paymentsForExport(db, c.gym.id, filters);
  say("payments export, rows", summary(paymentRows.map((r) => [r.paidAt.slice(0, 10), r.amount])), { ...paid });
  const leadRows = await reports.leadsForExport(db, c.gym.id, filters);
  say("leads export, rows", { count: leadRows.length }, { ...(await own.leadRows(db, now)) });
}

/** The same four facts about a payments export, however it was read. */
function summary(payments: [day: string, amount: number][]): Values {
  const days = payments.map(([day]) => day).sort();
  return {
    count: payments.length,
    amount: payments.reduce((sum, [, amount]) => sum + amount, 0),
    firstDay: days[0] ?? null,
    lastDay: days.at(-1) ?? null,
  };
}

// The downloaded files, through the same endpoint the browser calls, inside the same snapshot

type Ask = (name: "payments" | "leads", role: Role | null, c: Case) => Promise<Response>;

function parseCsv(text: string): string[][] {
  const lines: string[][] = [[]];
  for (const [, cell, end] of text.matchAll(/("(?:[^"]|"")*"|[^",\r\n]*)(,|\r\n)/g)) {
    lines[lines.length - 1].push(cell.startsWith('"') ? cell.slice(1, -1).replaceAll('""', '"') : cell);
    if (end !== ",") lines.push([]);
  }
  return lines.slice(0, -1);
}

async function checkDownloads(db: Db, ask: Ask, c: Case, today: string): Promise<void> {
  const { plan, trainer, source, method } = c.params;
  const scope: own.Scope = { gym: c.gym.id, today, from: c.from, to: c.to, plan, trainer, source, method };
  const [heading, ...payments] = parseCsv(await (await ask("payments", "owner", c)).text());
  const [day, amount] = ["Paid at (India time)", "Amount (rupees)"].map((title) => heading.indexOf(title));
  compare(c.name, "payments export, file", summary(payments.map((line) => [line[day].slice(0, 10), Number(line[amount])])), { ...(await own.paymentRows(db, scope)) });
  const leads = parseCsv(await (await ask("leads", "owner", c)).text());
  compare(c.name, "leads export, file", { count: leads.length - 1 }, { ...(await own.leadRows(db, scope)) });
}

async function checkExportRoles(ask: Ask, c: Case): Promise<void> {
  const allowed = { payments: ["owner", "manager"], leads: ["owner", "manager", "frontdesk"] };
  for (const name of ["payments", "leads"] as const) {
    for (const role of [null, "owner", "manager", "frontdesk", "trainer"] as const) {
      const expected = role === null ? 401 : allowed[name].includes(role) ? 200 : 403;
      compare("who may export", `${name} as ${role ?? "signed out"}`, { status: (await ask(name, role, c)).status }, { status: expected });
    }
  }
}

// Filters that may not touch a number: the dashboard's answer with them has to be its answer without

async function checkUntouched(db: Db, gym: Gym, today: string): Promise<void> {
  const people = (f: Filters) => reports.peopleNumbers(db, gym.id, f, today);
  const leads = async (f: Filters) => {
    const { leads: enquired, conversion } = await people(f);
    return [enquired, conversion, await reports.leadFunnel(db, gym.id, f), await reports.leadsBySource(db, gym.id, f)];
  };
  const members = async (f: Filters) => {
    const { activeMembers, newMembers, renewal } = await people(f);
    return [
      activeMembers,
      newMembers,
      renewal,
      await reports.joinedAndLapsed(db, gym.id, f, today),
      await reports.busyHours(db, gym.id, f),
      await reports.renewalByTrainer(db, gym.id, f, today),
    ];
  };
  const asOfToday = async (f: Filters) => {
    const { endingIn7, endingIn30 } = await people(f);
    return [
      (await reports.moneyNumbers(db, gym.id, f)).moneyDue,
      endingIn7,
      endingIn30,
      await reports.notVisiting(db, gym.id, f, today),
      await reports.endingWorth(db, gym.id, f, today),
      await reports.oldMoneyDue(db, gym.id, f, today),
    ];
  };

  const plain = parseFilters({}, today);
  const same = async (what: string, load: (f: Filters) => Promise<unknown>, filters: Filters) => {
    const unchanged = JSON.stringify(await load(filters)) === JSON.stringify(await load(plain));
    compare("filters that do not apply", what, { result: unchanged ? "same" : "changed" }, { result: "same" });
  };
  await same("leads by plan, trainer and method", leads, { ...plain, plan: gym.plans[0].id, trainer: gym.trainers[0].id, method: "cash" });
  await same("member numbers by method", members, { ...plain, method: "cash" });
  await same("numbers as of today by date range and method", asOfToday, { ...parseFilters({ range: "last-month" }, today), method: "cash" });
}

/** A link cannot ask for days after today, so "not after today" in the renewal rate is checked on the function itself. */
async function checkPastToday(db: Db, gym: Gym, today: string): Promise<void> {
  const period = { from: addDays(today, -29), to: addDays(today, 40) };
  const people = await reports.peopleNumbers(db, gym.id, { ...period, range: "custom" }, today);
  compare("a period that runs past today", "renewal rate", { ...people.renewal.current }, { ...(await own.renewals(db, { gym: gym.id, today, ...period })) });
  const each = (list: { trainerId: string; ended: number; renewed: number }[]) => named(list, (r) => r.trainerId, (r) => ({ ended: r.ended, renewed: r.renewed }));
  compare(
    "a period that runs past today",
    "renewal by trainer",
    each(await reports.renewalByTrainer(db, gym.id, { ...period, range: "custom" }, today)),
    each(await own.renewalByTrainer(db, { gym: gym.id, today, ...period })),
  );
}

// What the definitions page promises about the stored data

async function checkStored(db: Db, gym: Gym, today: string): Promise<void> {
  const stored = await own.storedTotals(db, gym.id);
  const { amount } = await own.moneyDue(db, { gym: gym.id, today, from: today, to: today });
  compare("stored values", `${gym.name}: members.due_amount adds up to money due`, { due: stored.due }, { due: amount });
  compare("stored values", `${gym.name}: members whose plan_ends_on is not their latest term's end`, { members: stored.wrongEnd }, { members: 0 });
  compare("stored values", `${gym.name}: members without exactly one new term`, { members: stored.notOneNew }, { members: 0 });
}

/** A snapshot is one connection, which takes one query at a time. The dashboard's functions send several at once. */
function inTurn(db: Db): Db {
  let last: Promise<unknown> = Promise.resolve();
  const execute = (query: Parameters<Db["execute"]>[0]) => {
    const next = last.then(() => db.execute(query));
    last = next.catch(() => undefined);
    return next;
  };
  return { execute } as unknown as Db;
}

const started = performance.now();
const payload = await getPayload({ config });
try {
  const database = await assertDemoDatabase(payload);
  const transactionID = await payload.db.beginTransaction({ isolationLevel: "repeatable read", accessMode: "read only" });
  if (!transactionID) throw new Error("The snapshot could not be opened.");
  try {
    const req = { payload, transactionID };
    const db = inTurn(await dbOf(req));
    const [mode] = await rows<{ isolation: string; readOnly: string; zone: string }>(
      db,
      sql`select current_setting('transaction_isolation') as isolation, current_setting('transaction_read_only') as "readOnly",
                 current_setting('TimeZone') as zone`,
    );
    if (mode.isolation !== "repeatable read" || mode.readOnly !== "on") throw new Error("This is not a read-only snapshot.");

    const today = await own.today(db);
    compare("today", "the India calendar day", { today: indiaDay() }, { today });
    const northline = await loadGym(db, "Northline Fitness");
    const southside = await loadGym(db, "Southside Strength");

    const ask: Ask = async (name, role, c) => {
      const endpoint = exportEndpoints.find((e: Endpoint) => e.path === `/gym/export/${name}.csv`);
      if (!endpoint) throw new Error(`There is no ${name} export.`);
      const user = role && { role, gym: c.gym.id, active: true };
      return endpoint.handler({ ...req, user, searchParams: new URLSearchParams(c.params) } as unknown as PayloadRequest);
    };

    const cases = await buildCases(db, today, northline, southside);
    for (const c of cases) {
      await rows(db, sql`select set_config('TimeZone', ${c.zone ?? mode.zone}, true)`);
      await checkCase(db, c, c.today ?? today);
      // The download always works from the real today.
      if (!c.today) await checkDownloads(db, ask, c, today);
    }
    await checkExportRoles(ask, cases[0]);
    await checkUntouched(db, northline, today);
    await checkPastToday(db, northline, today);
    for (const gym of [northline, southside]) await checkStored(db, gym, today);

    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    console.log(`\n${database}, ${today}: ${cases.length} cases, ${compared} values compared (${notZero} of them not zero) in ${seconds} s.`);
    console.log(differences.length === 0 ? "No differences." : `${differences.length} DIFFERENT:\n  ${differences.join("\n  ")}`);
    if (differences.length > 0) process.exitCode = 1;
  } finally {
    await payload.db.rollbackTransaction(transactionID);
  }
} finally {
  await payload.destroy();
}
