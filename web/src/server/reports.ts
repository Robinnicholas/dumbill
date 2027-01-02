import { addDays } from "../lib/dates.ts";
import type { Day, Weekday } from "../lib/types.ts";
import { rows, sql, type Db } from "./db.ts";
import { TERM_COUNTS, termCounts } from "./derived.ts";
import { bucketFor, previousPeriod, type Bucket, type Filters, type Method, type Source } from "./filters.ts";

// Every number on the dashboard comes from this file, and nowhere else.
// The meaning of each one is written in docs/metric-definitions.md; keep the two in step.
//
// Rules for this file:
// - every function takes the gym's id and filters on it in every query;
// - every value goes into the SQL as a bound parameter (sql`... ${value} ...`), never by string building;
// - days come from the India calendar: stored days are YYYY-MM-DD text, and timestamps are read
//   with `at time zone 'Asia/Kolkata'`;
// - Payload stores numbers as `numeric`, which arrives as text: cast every number you select (`::int`).

/** A value for the chosen period beside the same value for the period just before it. */
export interface Compared<T> {
  current: T;
  previous: T;
}

/** Money figures. Only owners and managers may be shown these. */
export interface MoneyNumbers {
  /** Rupees collected in the period, refunds taken off. */
  revenue: Compared<number>;
  /** How many payment rows that is, refunds included. Insights need it to judge the sample size. */
  payments: Compared<number>;
  /** Owed today across plan terms, and by how many members. Not tied to the period. */
  moneyDue: Owed;
}

export interface Owed {
  amount: number;
  members: number;
}

export interface PeopleNumbers {
  /** Members with a plan covering the last day of the period. */
  activeMembers: Compared<number>;
  newMembers: Compared<number>;
  leads: Compared<number>;
  /** Of the leads that enquired in the period, how many have joined. */
  conversion: Compared<{ leads: number; joined: number }>;
  /** Of the plan terms that ended in the period, how many were followed by another term. */
  renewal: Compared<{ ended: number; renewed: number }>;
  /** Members whose plan ends within 7 and within 30 days of today. Not tied to the period. */
  endingIn7: number;
  endingIn30: number;
}

export interface RevenuePoint {
  /** First day of the step. */
  start: Day;
  new: number;
  renewal: number;
  other: number;
}

export interface MemberFlowPoint {
  start: Day;
  joined: number;
  lapsed: number;
}

export interface Funnel {
  enquired: number;
  contacted: number;
  trial: number;
  joined: number;
  lost: number;
}

export interface PaymentExportRow {
  receiptNumber: string;
  /** India time, as "2027-01-12 18:05". */
  paidAt: string;
  member: string;
  phone: string;
  plan: string | null;
  kind: "new" | "renewal" | "other";
  method: Method;
  amount: number;
  note: string | null;
  receivedBy: string | null;
}

export interface LeadExportRow {
  name: string;
  phone: string;
  source: Source;
  stage: "new" | "contacted" | "trial" | "joined" | "lost";
  goal: string | null;
  enquiredOn: Day;
  followUpOn: Day | null;
  trialOn: Day | null;
  closedOn: Day | null;
  lostReason: string | null;
  owner: string | null;
}

type Sql = ReturnType<typeof sql>;
type Period = Pick<Filters, "from" | "to">;

/** The India day a payment was taken. */
const PAID_ON = sql`(p.paid_at at time zone 'Asia/Kolkata')::date`;

/** "and column = value" when that filter is set, nothing when it is not. */
function only(column: Sql, value: string | undefined): Sql {
  return value ? sql`and ${column} = ${value}` : sql``;
}

/**
 * The lead source of member m: the source of the lead that became that member, null when there is
 * none. A member with several leads takes the one that closed first, so the source filter and the
 * groups of "Revenue by lead source" always agree, and a subquery cannot multiply rows as a join would.
 */
const MEMBER_SOURCE = sql`(
  select l.source::text from leads l
  where l.gym_id = m.gym_id and l.member_id = m.id
  order by l.closed_on, l.enquired_on, l.id
  limit 1)`;

/** Payments of a period: p, with their plan term (t, empty for other sales) and member (m). */
function paymentsIn(gymId: string, filters: Filters, period: Period = filters): Sql {
  return sql`
    from payments p
    join members m on m.id = p.member_id and m.gym_id = p.gym_id
    left join memberships t on t.id = p.membership_id and t.gym_id = p.gym_id
    where p.gym_id = ${gymId}
      and ${PAID_ON} between ${period.from}::date and ${period.to}::date
      ${only(sql`t.plan_id`, filters.plan)}
      ${only(sql`m.trainer_id`, filters.trainer)}
      ${only(MEMBER_SOURCE, filters.source)}
      ${only(sql`p.method`, filters.method)}`;
}

/** Plan terms (t) with their member (m), without those refunded before their first day. The plan filter is the term's own plan. */
function terms(gymId: string, filters: Filters): Sql {
  return sql`
    from memberships t
    join members m on m.id = t.member_id and m.gym_id = t.gym_id
    where t.gym_id = ${gymId} and ${TERM_COUNTS}
      ${only(sql`t.plan_id`, filters.plan)}
      ${only(sql`m.trainer_id`, filters.trainer)}
      ${only(MEMBER_SOURCE, filters.source)}`;
}

/** Members (m) whose plan ends today or in the 30 days after. The plan filter is the plan they are on. */
function endingSoon(gymId: string, filters: Filters, today: Day): Sql {
  return sql`
    from members m
    where m.gym_id = ${gymId}
      and m.plan_ends_on between ${today} and ${addDays(today, 30)}
      ${only(sql`m.plan_id`, filters.plan)}
      ${only(sql`m.trainer_id`, filters.trainer)}
      ${only(MEMBER_SOURCE, filters.source)}`;
}

/** What is still owed on each plan term (due) that was not cancelled and is not paid in full. */
function dues(gymId: string, filters: Filters): Sql {
  return sql`
    from (
      select t.member_id, t.sold_on,
             t.price - t.discount - coalesce(
               (select sum(p.amount) from payments p where p.gym_id = t.gym_id and p.membership_id = t.id), 0) as amount
      ${terms(gymId, filters)} and t.cancelled_on is null
    ) due
    where due.amount > 0`;
}

const OWED = sql`coalesce(sum(due.amount), 0)::int as amount, count(distinct due.member_id)::int as members`;

/** A plan term (t) that ended in the period and by today, and was not cancelled. */
function endedIn({ from, to }: Period, today: Day): Sql {
  return sql`t.cancelled_on is null and t.ends_on between ${from} and ${to} and t.ends_on <= ${today}`;
}

/** Leads (l) that enquired in the period. */
function leadsIn(gymId: string, filters: Filters, period: Period = filters): Sql {
  return sql`
    from leads l
    where l.gym_id = ${gymId}
      and l.enquired_on between ${period.from} and ${period.to}
      ${only(sql`l.source`, filters.source)}`;
}

/** The member of a term has another term that starts after it. */
const HAS_LATER_TERM = sql`exists (
  select 1 from memberships later
  where later.gym_id = t.gym_id and later.member_id = t.member_id and later.starts_on > t.starts_on
    and ${termCounts("later")})`;

/**
 * Every day of the period with the first day of the step it falls in. Left joining to this
 * keeps empty steps. The first step starts with the period, even in the middle of a week or month.
 */
function stepDays(filters: Filters): Sql {
  return sql`
    select d::date as day, greatest(date_trunc(${bucketFor(filters)}, d)::date, ${filters.from}::date) as start
    from generate_series(${filters.from}::timestamp, ${filters.to}::timestamp, interval '1 day') d`;
}

async function one<T>(db: Db, query: Sql): Promise<T> {
  const [row] = await rows<T>(db, query);
  return row;
}

/** The same measure for the period and for the one before it. */
async function compared<T>(filters: Filters, measure: (period: Period) => Promise<T>): Promise<Compared<T>> {
  const [current, previous] = await Promise.all([measure(filters), measure(previousPeriod(filters))]);
  return { current, previous };
}

export async function moneyNumbers(db: Db, gymId: string, filters: Filters): Promise<MoneyNumbers> {
  const [collected, moneyDue] = await Promise.all([
    compared(filters, (period) =>
      one<{ amount: number; payments: number }>(
        db,
        sql`select coalesce(sum(p.amount), 0)::int as amount, count(*)::int as payments ${paymentsIn(gymId, filters, period)}`,
      ),
    ),
    one<Owed>(db, sql`select ${OWED} ${dues(gymId, filters)}`),
  ]);
  return {
    revenue: { current: collected.current.amount, previous: collected.previous.amount },
    payments: { current: collected.current.payments, previous: collected.previous.payments },
    moneyDue,
  };
}

export async function peopleNumbers(db: Db, gymId: string, filters: Filters, today: Day): Promise<PeopleNumbers> {
  const [activeMembers, newMembers, conversion, renewal, ending] = await Promise.all([
    compared(filters, async ({ to }) => {
      const { members } = await one<{ members: number }>(
        db,
        sql`select count(distinct t.member_id)::int as members ${terms(gymId, filters)}
            and t.starts_on <= ${to} and t.ends_on >= ${to}`,
      );
      return members;
    }),
    compared(filters, async ({ from, to }) => {
      const { joined } = await one<{ joined: number }>(
        db,
        sql`select count(*)::int as joined ${terms(gymId, filters)}
            and t.kind = 'new' and t.starts_on between ${from} and ${to}`,
      );
      return joined;
    }),
    compared(filters, (period) =>
      one<{ leads: number; joined: number }>(
        db,
        sql`select count(*)::int as leads, (count(*) filter (where l.stage = 'joined'))::int as joined
            ${leadsIn(gymId, filters, period)}`,
      ),
    ),
    compared(filters, (period) =>
      one<{ ended: number; renewed: number }>(
        db,
        sql`select count(*)::int as ended, (count(*) filter (where ${HAS_LATER_TERM}))::int as renewed
            ${terms(gymId, filters)} and ${endedIn(period, today)}`,
      ),
    ),
    one<{ in7: number; in30: number }>(
      db,
      sql`select (count(*) filter (where m.plan_ends_on <= ${addDays(today, 7)}))::int as in7, count(*)::int as in30
          ${endingSoon(gymId, filters, today)}`,
    ),
  ]);
  return {
    activeMembers,
    newMembers,
    leads: { current: conversion.current.leads, previous: conversion.previous.leads },
    conversion,
    renewal,
    endingIn7: ending.in7,
    endingIn30: ending.in30,
  };
}

export async function revenueOverTime(db: Db, gymId: string, filters: Filters): Promise<{ bucket: Bucket; points: RevenuePoint[] }> {
  const points = await rows<RevenuePoint>(
    db,
    sql`
    select to_char(step.start, 'YYYY-MM-DD') as start,
           coalesce(sum(paid.amount) filter (where paid.kind = 'new'), 0)::int as new,
           coalesce(sum(paid.amount) filter (where paid.kind = 'renewal'), 0)::int as renewal,
           coalesce(sum(paid.amount) filter (where paid.kind = 'other'), 0)::int as other
    from (${stepDays(filters)}) step
    left join (select ${PAID_ON} as day, p.kind, p.amount ${paymentsIn(gymId, filters)}) paid on paid.day = step.day
    group by step.start
    order by step.start`,
  );
  return { bucket: bucketFor(filters), points };
}

/** `planId` is null for sales that are not a plan. */
export async function revenueByPlan(db: Db, gymId: string, filters: Filters): Promise<{ planId: string | null; plan: string; amount: number }[]> {
  return rows(
    db,
    sql`
    select paid.plan_id as "planId", coalesce(plan.name, 'Other sales') as plan, sum(paid.amount)::int as amount
    from (select t.plan_id, p.amount ${paymentsIn(gymId, filters)}) paid
    left join plans plan on plan.id = paid.plan_id and plan.gym_id = ${gymId}
    group by paid.plan_id, plan.name
    having sum(paid.amount) <> 0
    order by sum(paid.amount) desc, plan.name`,
  );
}

export async function revenueByMethod(db: Db, gymId: string, filters: Filters): Promise<{ method: Method; amount: number }[]> {
  return rows(
    db,
    sql`select p.method::text as method, sum(p.amount)::int as amount ${paymentsIn(gymId, filters)}
        group by p.method order by sum(p.amount) desc, p.method`,
  );
}

/**
 * Revenue by the paying member's lead source; `source` is null for members with no lead on record.
 * `members` is how many different members paid. The amounts add up to revenue collected.
 */
export async function revenueBySource(db: Db, gymId: string, filters: Filters): Promise<{ source: Source | null; amount: number; members: number }[]> {
  return rows(
    db,
    sql`
    select paid.source, sum(paid.amount)::int as amount,
           (count(distinct paid.member_id) filter (where paid.amount > 0))::int as members
    from (select ${MEMBER_SOURCE} as source, p.member_id, p.amount ${paymentsIn(gymId, filters)}) paid
    group by paid.source
    having sum(paid.amount) <> 0
    order by sum(paid.amount) desc, paid.source`,
  );
}

export async function leadFunnel(db: Db, gymId: string, filters: Filters): Promise<Funnel> {
  return one(
    db,
    sql`
    select count(*)::int as enquired,
           count(l.contacted_on)::int as contacted,
           count(l.trial_on)::int as trial,
           (count(*) filter (where l.stage = 'joined'))::int as joined,
           (count(*) filter (where l.stage = 'lost'))::int as lost
    ${leadsIn(gymId, filters)}`,
  );
}

export async function leadsBySource(db: Db, gymId: string, filters: Filters): Promise<{ source: Source; leads: number; joined: number }[]> {
  return rows(
    db,
    sql`select l.source::text as source, count(*)::int as leads, (count(*) filter (where l.stage = 'joined'))::int as joined
        ${leadsIn(gymId, filters)}
        group by l.source order by count(*) desc, l.source`,
  );
}

export async function joinedAndLapsed(db: Db, gymId: string, filters: Filters, today: Day): Promise<{ bucket: Bucket; points: MemberFlowPoint[] }> {
  const points = await rows<MemberFlowPoint>(
    db,
    sql`
    select to_char(step.start, 'YYYY-MM-DD') as start,
           (count(*) filter (where change.joined))::int as joined,
           (count(*) filter (where not change.joined))::int as lapsed
    from (${stepDays(filters)}) step
    left join (
      select t.starts_on::date as day, true as joined ${terms(gymId, filters)}
        and t.kind = 'new' and t.starts_on between ${filters.from} and ${filters.to}
      union all
      select t.ends_on::date, false ${terms(gymId, filters)}
        and t.ends_on between ${filters.from} and ${filters.to} and t.ends_on < ${today} and not ${HAS_LATER_TERM}
    ) change on change.day = step.day
    group by step.start
    order by step.start`,
  );
  return { bucket: bucketFor(filters), points };
}

/** Check-ins by weekday (0 is Sunday) and hour of the day in India. Hours with none are left out. */
export async function busyHours(db: Db, gymId: string, filters: Filters): Promise<{ weekday: Weekday; hour: number; visits: number }[]> {
  return rows(
    db,
    sql`
    select extract(dow from a.day::date)::int as weekday,
           extract(hour from a.checked_in_at at time zone 'Asia/Kolkata')::int as hour,
           count(*)::int as visits
    from attendance a
    join members m on m.id = a.member_id and m.gym_id = a.gym_id
    where a.gym_id = ${gymId}
      and a.day between ${filters.from} and ${filters.to}
      ${only(sql`m.plan_id`, filters.plan)}
      ${only(sql`m.trainer_id`, filters.trainer)}
      ${only(MEMBER_SOURCE, filters.source)}
    group by 1, 2
    order by 1, 2`,
  );
}

/** How many days without a check-in make a paying member "not coming". */
const NOT_VISITING_DAYS = 14;

/**
 * Members with a plan today who have not checked in on any of the last 14 days, and what the
 * plans they are on are worth. Left out: members who joined or came back within those days,
 * members paused on any of them, and plans ended by a refund. As of today.
 */
export async function notVisiting(db: Db, gymId: string, filters: Filters, today: Day): Promise<{ days: number; memberIds: string[]; worth: number }> {
  const first = addDays(today, 1 - NOT_VISITING_DAYS);
  const found = await one<{ memberIds: string[]; worth: number }>(
    db,
    sql`
    select coalesce(array_agg(distinct t.member_id::text), '{}') as "memberIds", coalesce(sum(t.price - t.discount), 0)::int as worth
    ${terms(gymId, filters)}
      and t.starts_on <= ${today} and t.ends_on >= ${today} and t.cancelled_on is null
      and exists (
        select 1 from memberships since
        where since.gym_id = t.gym_id and since.member_id = t.member_id
          and since.starts_on <= ${first} and since.ends_on >= ${first} and ${termCounts("since")})
      and not exists (
        select 1 from pauses z
        where z.gym_id = t.gym_id and z.member_id = t.member_id and z."from" <= ${today} and z.until >= ${first})
      and not exists (
        select 1 from attendance a
        where a.gym_id = t.gym_id and a.member_id = t.member_id and a.day between ${first} and ${today})`,
  );
  return { days: NOT_VISITING_DAYS, ...found };
}

/**
 * The members of "Plans ending in 30 days", and what the plans that are ending are worth.
 * A plan ended by a refund is worth nothing here: that money has already gone back.
 */
export async function endingWorth(db: Db, gymId: string, filters: Filters, today: Day): Promise<{ members: number; worth: number }> {
  return one(
    db,
    sql`
    select count(*)::int as members,
           coalesce(sum((
             select case when t.cancelled_on is null then t.price - t.discount else 0 end
             from memberships t
             where t.gym_id = m.gym_id and t.member_id = m.id and ${TERM_COUNTS}
             order by t.ends_on desc, t.starts_on desc
             limit 1)), 0)::int as worth
    ${endingSoon(gymId, filters, today)}`,
  );
}

/** The part of money due that is on plan terms sold more than 30 days ago. */
export async function oldMoneyDue(db: Db, gymId: string, filters: Filters, today: Day): Promise<Owed> {
  return one(db, sql`select ${OWED} ${dues(gymId, filters)} and due.sold_on < ${addDays(today, -30)}`);
}

/** The renewal rate of each of the gym's trainers' members. With a trainer filter, that trainer alone. */
export async function renewalByTrainer(
  db: Db,
  gymId: string,
  filters: Filters,
  today: Day,
): Promise<{ trainerId: string; trainer: string; ended: number; renewed: number }[]> {
  return rows(
    db,
    sql`
    select m.trainer_id as "trainerId",
           (select u.name from users u where u.id = m.trainer_id and u.gym_id = ${gymId}) as trainer,
           count(*)::int as ended, (count(*) filter (where ${HAS_LATER_TERM}))::int as renewed
    ${terms(gymId, filters)} and ${endedIn(filters, today)}
      and m.trainer_id in (select u.id from users u where u.gym_id = ${gymId})
    group by m.trainer_id
    order by 2, 1`,
  );
}

/** The first day the gym has a plan on record, null when it has none. Earlier days cannot be compared with. */
export async function firstDayOnRecord(db: Db, gymId: string): Promise<Day | null> {
  const { day } = await one<{ day: Day | null }>(db, sql`select min(starts_on) as day from memberships where gym_id = ${gymId}`);
  return day;
}

export async function paymentsForExport(db: Db, gymId: string, filters: Filters): Promise<PaymentExportRow[]> {
  return rows(
    db,
    sql`
    select p.receipt_number as "receiptNumber",
           to_char(p.paid_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') as "paidAt",
           m.name as member, m.phone,
           (select plan.name from plans plan where plan.id = t.plan_id and plan.gym_id = p.gym_id) as plan,
           p.kind::text as kind, p.method::text as method, p.amount::int as amount, p.note,
           (select u.name from users u where u.id = p.received_by_id and u.gym_id = p.gym_id) as "receivedBy"
    ${paymentsIn(gymId, filters)}
    order by p.paid_at, p.receipt_number`,
  );
}

export async function leadsForExport(db: Db, gymId: string, filters: Filters): Promise<LeadExportRow[]> {
  return rows(
    db,
    sql`
    select l.name, l.phone, l.source::text as source, l.stage::text as stage, l.goal::text as goal,
           l.enquired_on as "enquiredOn", l.follow_up_on as "followUpOn", l.trial_on as "trialOn",
           l.closed_on as "closedOn", l.lost_reason::text as "lostReason",
           (select u.name from users u where u.id = l.owner_id and u.gym_id = l.gym_id) as owner
    ${leadsIn(gymId, filters)}
    order by l.enquired_on, l.name`,
  );
}

/** What the plan and trainer filters offer. Plans no longer sold are included: they have past sales. */
export async function filterChoices(db: Db, gymId: string): Promise<{ plans: { id: string; name: string }[]; trainers: { id: string; name: string }[] }> {
  const [plans, trainers] = await Promise.all([
    rows<{ id: string; name: string }>(db, sql`select id, name from plans where gym_id = ${gymId} order by months, price, name`),
    rows<{ id: string; name: string }>(
      db,
      sql`select u.id, u.name from users u
          where u.gym_id = ${gymId}
            and (u.role = 'trainer' or exists (select 1 from members m where m.gym_id = u.gym_id and m.trainer_id = u.id))
          order by u.name`,
    ),
  ]);
  return { plans, trainers };
}
