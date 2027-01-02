import { addDays, weekdayOf } from "../src/lib/dates.ts";
import type { Day } from "../src/lib/types.ts";
import { rows, sql, type Db } from "../src/server/db.ts";
import { METHODS, SOURCES } from "../src/server/filters.ts";
import { presets } from "./independent.ts";

// The periods and filters that dashboard-numbers.ts compares. Dates are worked out from today and
// ids are looked up by name, so a re-seed or another day does not break anything.

export interface Gym {
  id: string;
  name: string;
  plans: Choice[];
  trainers: Choice[];
}

interface Choice {
  id: string;
  name: string;
}

export interface Case {
  name: string;
  gym: Gym;
  /** What the page's URL holds. */
  params: Record<string, string>;
  /** The period that URL has to mean. */
  from: Day;
  to: Day;
  /** The day the page is opened, when that is not today. Money due still counts every payment there is by now. */
  today?: Day;
  /** The database session's time zone, when the case is about that. */
  zone?: string;
}

export async function loadGym(db: Db, name: string): Promise<Gym> {
  const [gym] = await rows<Choice>(db, sql`select id::text as id, name from gyms where name = ${name}`);
  if (!gym) throw new Error(`There is no gym called "${name}" in this database. Run "pnpm seed" first.`);
  const plans = await rows<Choice>(db, sql`select id::text as id, name from plans where gym_id = ${gym.id} order by months`);
  const trainers = await rows<Choice>(
    db,
    sql`select id::text as id, name from users where gym_id = ${gym.id} and role = 'trainer' order by name`,
  );
  return { ...gym, plans, trainers };
}

interface Edges {
  firstRecord: Day;
  /** India days on which something happened between midnight and 5:30 am, when UTC is still on the day before. */
  nights: Day[];
  /** Days on which a cancelled plan term ends. */
  cutShort: Day[];
}

async function loadEdges(db: Db, gym: Gym): Promise<Edges> {
  const [edges] = await rows<Edges>(
    db,
    sql`
    with stamps as (
      select paid_at as at from payments where gym_id = ${gym.id}
      union all select checked_in_at from attendance where gym_id = ${gym.id}
    )
    select (select min(day) from (
              select min(starts_on) as day from memberships where gym_id = ${gym.id}
              union all select min(enquired_on) from leads where gym_id = ${gym.id}
              union all select min(day) from attendance where gym_id = ${gym.id}
              union all select min(at at time zone 'Asia/Kolkata')::date::text from stamps) firsts) as "firstRecord",
           (select coalesce(json_agg(distinct (at at time zone 'Asia/Kolkata')::date::text), '[]') from stamps
             where (at at time zone 'Asia/Kolkata')::date <> (at at time zone 'UTC')::date) as nights,
           (select coalesce(json_agg(distinct ends_on), '[]') from memberships
             where gym_id = ${gym.id} and cancelled_on is not null) as "cutShort"`,
  );
  return edges;
}

/** The last day on or before this one that falls on the given weekday (0 is Sunday). */
function back(day: Day, weekday: number): Day {
  return addDays(day, -((weekdayOf(day) - weekday + 7) % 7));
}

export async function buildCases(db: Db, today: Day, northline: Gym, southside: Gym): Promise<Case[]> {
  const cases: Case[] = [];
  const ranges = await presets(db, today);
  const preset = (range: string) => {
    const found = ranges.find((r) => r.range === range);
    if (!found) throw new Error(`No preset called ${range}`);
    return { params: { range }, from: found.from, to: found.to };
  };
  const custom = (from: Day, to: Day) => ({ params: { from, to }, from, to });
  const add = (name: string, period: Omit<Case, "name" | "gym">, filters: Record<string, string> = {}, gym = northline) =>
    cases.push({ ...period, name, gym, params: { ...period.params, ...filters } });

  const last30 = preset("30d");
  const last12 = preset("12m");
  const thisMonth = preset("month");
  const lastMonth = preset("last-month");
  const midweek = custom(back(addDays(today, -75), 3), back(addDays(today, -12), 4));
  const midweekDays = custom(back(addDays(lastMonth.from, -4), 3), back(addDays(lastMonth.from, 16), 4));

  // Periods
  add("no filters", { ...last30, params: {} });
  for (const { range } of ranges) add(`range ${range}`, preset(range));
  add("custom, one day", custom(today, today));
  add("custom, Wednesday to Thursday over a month end, by day", midweekDays);
  add("custom, Wednesday to Thursday over month ends, by week", midweek);
  add("custom, mid-month to mid-month, by month", custom(`${addDays(today, -330).slice(0, 8)}17`, `${addDays(today, -40).slice(0, 8)}11`));
  for (const length of [31, 32, 182, 183]) {
    const to = addDays(today, -3);
    add(`custom, ${length} days`, custom(addDays(to, 1 - length), to));
  }

  // Each filter alone, with every value it can take
  const plans = northline.plans;
  const trainers = northline.trainers;
  for (const [label, period] of [["30d", last30], ["12m", last12]] as const) {
    for (const plan of plans) add(`plan ${plan.name}, ${label}`, period, { plan: plan.id });
    for (const trainer of trainers) add(`trainer ${trainer.name}, ${label}`, period, { trainer: trainer.id });
    for (const source of SOURCES) add(`source ${source}, ${label}`, period, { source });
    for (const method of METHODS) add(`method ${method}, ${label}`, period, { method });
  }

  // Combinations
  for (const plan of plans) {
    for (const trainer of trainers) {
      add(`plan ${plan.name} + trainer ${trainer.name}, 12m`, last12, { plan: plan.id, trainer: trainer.id });
    }
  }
  const [plan, trainer] = [plans[0], trainers[trainers.length - 1]];
  // Every lead source with every value of every other filter, and over days the presets do not cover
  for (const source of SOURCES) {
    for (const p of plans) add(`source ${source} + plan ${p.name}, 12m`, last12, { source, plan: p.id });
    for (const t of trainers) add(`source ${source} + trainer ${t.name}, 12m`, last12, { source, trainer: t.id });
    for (const method of METHODS) add(`source ${source} + method ${method}, 12m`, last12, { source, method });
    add(`source ${source}, mid-week`, midweek, { source });
    add(`source ${source}, mid-week, by day`, midweekDays, { source });
  }
  const all = { plan: plan.id, trainer: trainer.id, source: "walk-in", method: "upi" };
  add("plan + method, 90d", preset("90d"), { plan: plan.id, method: "cash" });
  add("plan, this month", thisMonth, { plan: plan.id });
  add("trainer + source, this month", thisMonth, { trainer: trainer.id, source: "walk-in" });
  add("source + method, this month", thisMonth, { source: "instagram", method: "upi" });
  add("source, last month", lastMonth, { source: "walk-in" });
  add("plan + trainer, last month", lastMonth, { plan: plan.id, trainer: trainer.id });
  add("trainer + method, last month", lastMonth, { trainer: trainer.id, method: "upi" });
  add("source + method, 12m", last12, { source: "instagram", method: "card" });
  add("trainer + source, mid-week", midweek, { trainer: trainer.id, source: "referral" });
  add("plan + trainer + source, 90d", preset("90d"), { plan: plan.id, trainer: trainer.id, source: "google" });
  add("all four filters, 30d", last30, all);
  add("all four filters, mid-week", midweek, all);
  add("all four filters, 12m", last12, all);

  // The month presets have a previous period of their own. The same days picked by hand do not.
  add("custom, the days of this month", custom(thisMonth.from, thisMonth.to));
  add("custom, the days of last month", custom(lastMonth.from, lastMonth.to));
  add("custom, the days of last month, one source", custom(lastMonth.from, lastMonth.to), { source: "walk-in" });
  // And as the page was at the end of the latest March, which has more days than the month before it
  const thisYear = `${today.slice(0, 4)}-03-31`;
  const marchEnd = thisYear <= today ? thisYear : `${Number(today.slice(0, 4)) - 1}-03-31`;
  for (const day of [addDays(marchEnd, -1), marchEnd]) {
    for (const { range, from, to } of (await presets(db, day)).filter((r) => r.range === "month" || r.range === "last-month")) {
      add(`range ${range}, on ${day}`, { params: { range }, from, to, today: day });
      add(`range ${range} + trainer, on ${day}`, { params: { range }, from, to, today: day }, { trainer: trainer.id });
      add(`custom, the days of ${range}, on ${day}`, { ...custom(from, to), today: day });
    }
  }

  // Days where an off-by-one would show
  const edges = await loadEdges(db, northline);
  for (const day of edges.nights.slice(-3)) {
    add(`night records: ends the day before ${day}`, custom(addDays(day, -6), addDays(day, -1)));
    add(`night records: starts on ${day}`, custom(day, day));
  }
  for (const day of edges.cutShort.slice(-2)) add(`a term was cut short on ${day}`, custom(day, day));
  add("before the first record", custom(addDays(edges.firstRecord, -60), addDays(edges.firstRecord, -20)));

  // The other gym, alone and with ids that belong to Northline
  for (const range of ["30d", "90d", "12m"]) add(`Southside, ${range}`, preset(range), {}, southside);
  for (const p of southside.plans) add(`Southside, plan ${p.name}, 12m`, last12, { plan: p.id }, southside);
  for (const source of SOURCES) add(`Southside, source ${source}, 12m`, last12, { source }, southside);
  for (const t of southside.trainers) add(`Southside, trainer ${t.name}, 12m`, last12, { trainer: t.id }, southside);
  add("Southside with a Northline plan, 12m", last12, { plan: plan.id }, southside);
  add("Southside with a Northline trainer, 12m", last12, { trainer: trainer.id }, southside);

  // The answer may not depend on the time zone the database session happens to use
  for (const zone of ["UTC", "Pacific/Honolulu", "Pacific/Kiritimati"]) {
    add(`session in ${zone}, 30d`, { ...last30, zone });
    add(`session in ${zone}, mid-week`, { ...midweek, zone });
    add(`session in ${zone}, 12m`, { ...last12, zone });
  }
  return cases;
}
