import { rows, sql, type Db } from "../src/server/db.ts";
import type { Day } from "../src/lib/types.ts";

// A second, independent reading of docs/metric-definitions.md, used only to check the dashboard.
// It was written from that page and the schema, without looking at src/server/reports.ts, and the
// queries are shaped differently on purpose. Keep it that way: when a number changes, change this
// file from the definitions page, never by copying the dashboard's SQL.
//
// Each query sits under the sentence it implements and uses only the filters that the page's
// filter table allows for that number, whatever else is set.

export interface Scope {
  gym: string;
  today: Day;
  from: Day;
  to: Day;
  /** The preset the page's link names. Left out for a custom range. */
  range?: string;
  plan?: string;
  trainer?: string;
  source?: string;
  method?: string;
}

/** True in SQL when the filter is not set, or the column has the chosen value. */
function matches(column: ReturnType<typeof sql>, value: string | undefined) {
  return sql`(${value ?? null}::text is null or ${column}::text = ${value ?? null}::text)`;
}

/** Every day of the period, both ends included, with the instants it begins and ends in India. */
function daysOf(s: Scope) {
  return sql`
    select (${s.from}::date + n) as day,
           ((${s.from}::date + n)::timestamp at time zone 'Asia/Kolkata') as begins,
           ((${s.from}::date + n + 1)::timestamp at time zone 'Asia/Kolkata') as ends
    from generate_series(0, ${s.to}::date - ${s.from}::date) as n`;
}

/**
 * "A member's lead source is the source of the lead of the same gym whose member_id is the member. If more
 * than one lead points at the member, only one counts: the one that closed first (earliest closed_on, a lead
 * with none last; then earliest enquired_on; then smallest id)." One row for each member who has one, so
 * joining it never repeats a row.
 */
function memberSources(s: Scope) {
  return sql`
    select distinct on (l.member_id) l.member_id, l.source::text as source
    from leads l
    where l.gym_id = ${s.gym}::uuid and l.member_id is not null
    order by l.member_id, l.closed_on::date asc nulls last, l.enquired_on::date asc nulls last, l.id asc`;
}

/** The gym's members with their lead source beside them, empty when there is none on record. */
function membersOf(s: Scope) {
  return sql`
    select m.id, m.plan_id, m.trainer_id, origin.source
    from members m
    left join (${memberSources(s)}) origin on origin.member_id = m.id
    where m.gym_id = ${s.gym}::uuid`;
}

/** "A plan term refunded before its first day never ran" and is not one of the member's plans. For a plan term t. */
const NEVER_RAN = sql`coalesce(t.cancelled_on::date < t.starts_on::date, false)`;

/** The gym's plan terms with real dates, and the start of the member's last-starting term beside each. */
function termsOf(s: Scope) {
  return sql`
    select t.id, t.member_id, t.plan_id, t.kind, t.cancelled_on, t.price, t.discount,
           t.sold_on::date as sold, t.starts_on::date as starts, t.ends_on::date as ends,
           max(t.starts_on::date) over (partition by t.member_id) as last_start,
           m.trainer_id, m.source
    from memberships t
    join (${membersOf(s)}) m on m.id = t.member_id
    where t.gym_id = ${s.gym}::uuid and not (${NEVER_RAN})`;
}

/** The three filters of numbers about plan terms: the term's plan, the member's trainer and the member's lead source. */
function termFilters(s: Scope) {
  return sql`${matches(sql`t.plan_id`, s.plan)} and ${matches(sql`t.trainer_id`, s.trainer)} and ${matches(sql`t.source`, s.source)}`;
}

/** The payments that count as revenue collected in the period, one row each with its India day. */
function takingsOf(s: Scope) {
  return sql`
    select d.day, p.id, p.member_id, p.amount, p.kind, p.method, t.plan_id, origin.source
    from (${daysOf(s)}) d
    join payments p on p.paid_at >= d.begins and p.paid_at < d.ends
    left join memberships t on t.id = p.membership_id and t.gym_id = p.gym_id
    left join (${memberSources(s)}) origin on origin.member_id = p.member_id
    where p.gym_id = ${s.gym}::uuid
      and ${matches(sql`origin.source`, s.source)}
      and ${matches(sql`t.plan_id`, s.plan)}
      and ${matches(sql`p.method`, s.method)}
      and (${s.trainer ?? null}::uuid is null
           or p.member_id in (select id from members where gym_id = ${s.gym}::uuid and trainer_id = ${s.trainer ?? null}::uuid))`;
}

/**
 * "A period of up to 31 days is drawn by day, up to 182 days by week (Monday to Sunday), longer by
 * month. Each step is named by its first day. The first and last steps only hold days inside the period."
 */
function stepDaysOf(s: Scope) {
  return sql`
    select day,
           case when ${s.to}::date - ${s.from}::date + 1 <= 31 then day
                when ${s.to}::date - ${s.from}::date + 1 <= 182 then day - (extract(isodow from day)::int - 1)
                else day - (extract(day from day)::int - 1)
           end as step
    from (${daysOf(s)}) d`;
}

// The period

/** "Today is the calendar day in India (Asia/Kolkata)." */
export async function today(db: Db): Promise<Day> {
  const [row] = await rows<{ day: Day }>(db, sql`select to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM-DD') as day`);
  return row.day;
}

/** "The default is the last 30 days: today - 29 to today", and the other presets by their labels. */
export async function presets(db: Db, day: Day): Promise<{ range: string; from: Day; to: Day }[]> {
  return rows(
    db,
    sql`with t as (select ${day}::date as today, date_trunc('month', ${day}::date::timestamp)::date as month_start)
        select r.range, r.first::text as "from", r.last::text as "to"
        from t, lateral (values
          ('7d', today - 6, today),
          ('30d', today - 29, today),
          ('90d', today - 89, today),
          ('month', month_start, today),
          ('last-month', (month_start - interval '1 month')::date, month_start - 1),
          ('12m', (today - interval '12 months')::date + 1, today)
        ) as r(range, first, last)`,
  );
}

/**
 * "Previous period is the same number of days ending the day before `from`." The exceptions: "This month is
 * compared with the same days of the month before: from its 1st to the same date, or to its last day when it is
 * shorter. Last month is compared with the whole month before it. A custom range is always compared with the same
 * number of days before it." So: walk back from the day before `from`, and keep the days the sentence names. A
 * shorter month simply has no day with a later date to keep.
 */
export async function previous(db: Db, s: Scope): Promise<{ from: Day; to: Day }> {
  const [row] = await rows<{ from: Day; to: Day }>(
    db,
    sql`select min(day)::text as "from", max(day)::text as "to"
        from (select ${s.from}::date - back as day, back
              from generate_series(1, greatest(31, ${s.to}::date - ${s.from}::date + 1)) as back) d
        where case ${s.range ?? "custom"}::text
                when 'month' then to_char(day, 'YYYY-MM') = to_char(${s.from}::date - 1, 'YYYY-MM')
                                  and to_char(day, 'DD') <= to_char(${s.to}::date, 'DD')
                when 'last-month' then to_char(day, 'YYYY-MM') = to_char(${s.from}::date - 1, 'YYYY-MM')
                else back <= ${s.to}::date - ${s.from}::date + 1
              end`,
  );
  return row;
}

// Headline numbers

/** "The sum of payments.amount for payments whose India day of paid_at is in the period." */
export async function revenue(db: Db, s: Scope): Promise<number> {
  const [row] = await rows<{ total: number }>(
    db,
    sql`select coalesce(sum(of_day), 0)::float8 as total
        from (select day, sum(amount) as of_day from (${takingsOf(s)}) p group by day) d`,
  );
  return row.total;
}

/**
 * "Members who have at least one plan term with starts_on <= D <= ends_on, where D is the last day
 * of the period. Each member counts once. Plan filter: the term covering D must be for that plan."
 */
export async function activeMembers(db: Db, s: Scope): Promise<number> {
  const [row] = await rows<{ n: number }>(
    db,
    sql`select count(*)::int as n
        from (${membersOf(s)}) m
        where ${matches(sql`m.trainer_id`, s.trainer)} and ${matches(sql`m.source`, s.source)}
          and ${s.to}::date in (
            select t.starts_on::date + n
            from memberships t, generate_series(0, t.ends_on::date - t.starts_on::date) as n
            where t.member_id = m.id and t.gym_id = ${s.gym}::uuid and not (${NEVER_RAN}) and ${matches(sql`t.plan_id`, s.plan)})`,
  );
  return row.n;
}

/** "Plan terms with kind = 'new' whose starts_on is in the period." */
export async function newMembers(db: Db, s: Scope): Promise<number> {
  const [row] = await rows<{ n: number }>(
    db,
    sql`select count(t.id)::int as n
        from (${daysOf(s)}) d
        join (${termsOf(s)}) t on t.starts = d.day
        where t.kind = 'new' and ${termFilters(s)}`,
  );
  return row.n;
}

/**
 * "Leads whose enquired_on is in the period." "Of the leads counted above, the share whose stage is joined."
 * "Contacted: contacted_on is filled in. Trial booked: trial_on is filled in. Joined: stage = 'joined'. Lost: stage = 'lost'."
 */
export interface Funnel {
  enquired: number;
  contacted: number;
  trial: number;
  joined: number;
  lost: number;
}

export async function leadFunnel(db: Db, s: Scope): Promise<Funnel> {
  const [row] = await rows<Funnel>(
    db,
    sql`select count(l.id)::int as enquired,
               count(l.contacted_on)::int as contacted,
               count(l.trial_on)::int as trial,
               coalesce(sum((l.stage = 'joined')::int), 0)::int as joined,
               coalesce(sum((l.stage = 'lost')::int), 0)::int as lost
        from (${daysOf(s)}) d
        join leads l on l.enquired_on::date = d.day
        where l.gym_id = ${s.gym}::uuid and ${matches(sql`l.source`, s.source)}`,
  );
  return row;
}

/**
 * "Take the plan terms that are not cancelled and whose ends_on is in the period and not after today.
 * A term counts as renewed when the same member has another plan term that starts after this one started."
 */
export async function renewals(db: Db, s: Scope): Promise<{ ended: number; renewed: number }> {
  const [row] = await rows<{ ended: number; renewed: number }>(
    db,
    sql`select count(*)::int as ended, coalesce(sum((t.last_start > t.starts)::int), 0)::int as renewed
        from (${daysOf(s)}) d
        join (${termsOf(s)}) t on t.ends = d.day
        where d.day <= ${s.today}::date
          and t.cancelled_on is null
          and ${termFilters(s)}`,
  );
  return row;
}

/**
 * "For each plan term that is not cancelled: price - discount - (sum of all payments.amount with that
 * membership_id), and zero if that is negative. Money due is the sum over terms. Also shown: how many
 * members have any. Always as of today; the date range does not apply."
 */
export async function moneyDue(db: Db, s: Scope): Promise<{ amount: number; members: number }> {
  const [row] = await rows<{ amount: number; members: number }>(
    db,
    sql`with ledger as (
          select t.id as term, t.price - t.discount as owed from (${termsOf(s)}) t
          union all
          select p.membership_id, -p.amount from payments p
          where p.gym_id = ${s.gym}::uuid and p.membership_id is not null
        ),
        balance as (select term, sum(owed) as owed from ledger group by term having sum(owed) > 0)
        select coalesce(sum(b.owed), 0)::float8 as amount, count(distinct t.member_id)::int as members
        from balance b
        join (${termsOf(s)}) t on t.id = b.term
        where t.cancelled_on is null
          and ${termFilters(s)}`,
  );
  return row;
}

/**
 * "Members whose latest plan term (the one with the greatest ends_on) ends on a day from today to
 * today + 7 (or today + 30), both included. Always as of today. Plan filter: the member's current
 * plan (members.plan_id)." The latest term is worked out here, not read from members.plan_ends_on.
 */
export async function plansEnding(db: Db, s: Scope): Promise<{ in7: number; in30: number }> {
  const [row] = await rows<{ in7: number; in30: number }>(
    db,
    sql`select coalesce(sum((days_left between 0 and 7)::int), 0)::int as in7,
               coalesce(sum((days_left between 0 and 30)::int), 0)::int as in30
        from (select t.member_id, max(t.ends) - ${s.today}::date as days_left
              from (${termsOf(s)}) t group by t.member_id) latest
        join (${membersOf(s)}) m on m.id = latest.member_id
        where ${matches(sql`m.plan_id`, s.plan)} and ${matches(sql`m.trainer_id`, s.trainer)} and ${matches(sql`m.source`, s.source)}`,
  );
  return row;
}

// Charts

export interface Step {
  /** The first day of the week or month, even when that day is before the period. */
  calendarStart: Day;
  /** The first day of the step that is inside the period. */
  firstDay: Day;
  lastDay: Day;
}

/** The size of the steps, from the same sentence. */
export async function stepSize(db: Db, s: Scope): Promise<string> {
  const [row] = await rows<{ size: string }>(
    db,
    sql`select case when count(*) <= 31 then 'day' when count(*) <= 182 then 'week' else 'month' end as size
        from (${daysOf(s)}) d`,
  );
  return row.size;
}

const STEP = sql`step::text as "calendarStart", min(d.day)::text as "firstDay", max(d.day)::text as "lastDay"`;

/** "Revenue collected (above), per step, split by payments.kind: new, renewal, other." */
export async function revenueOverTime(
  db: Db,
  s: Scope,
): Promise<(Step & { new: number; renewal: number; other: number })[]> {
  return rows(
    db,
    sql`with per_day as (
          select day, kind, sum(amount) as amount from (${takingsOf(s)}) p group by day, kind
        )
        select ${STEP},
               coalesce(sum(n.amount), 0)::float8 as "new",
               coalesce(sum(r.amount), 0)::float8 as renewal,
               coalesce(sum(o.amount), 0)::float8 as other
        from (${stepDaysOf(s)}) d
        left join per_day n on n.day = d.day and n.kind = 'new'
        left join per_day r on r.day = d.day and r.kind = 'renewal'
        left join per_day o on o.day = d.day and o.kind = 'other'
        group by step order by step`,
  );
}

/**
 * "Revenue collected, grouped by the plan of the payment's plan term. Payments with no plan term form
 * one group, 'Other sales'. Groups that come to zero are left out."
 */
export async function revenueByPlan(db: Db, s: Scope): Promise<{ planId: string | null; plan: string; amount: number }[]> {
  return rows(
    db,
    sql`select p.plan_id::text as "planId",
               coalesce((select name from plans where id = p.plan_id and gym_id = ${s.gym}::uuid), 'Other sales') as plan,
               sum(p.amount)::float8 as amount
        from (${takingsOf(s)}) p
        group by p.plan_id having sum(p.amount) <> 0 order by 2`,
  );
}

/** "Revenue collected, grouped by payments.method." */
export async function revenueByMethod(db: Db, s: Scope): Promise<{ method: string; amount: number }[]> {
  return rows(
    db,
    sql`select p.method::text as method, sum(p.amount)::float8 as amount
        from (${takingsOf(s)}) p group by p.method order by 1`,
  );
}

/**
 * "Revenue collected, grouped by the paying member's lead source. Members with no lead on record form one
 * group. Groups that come to zero are left out. Beside each amount: how many different members paid (members
 * with at least one payment above zero in that group; a refund is not a payment here)."
 */
export async function revenueBySource(db: Db, s: Scope): Promise<{ source: string | null; amount: number; members: number }[]> {
  return rows(
    db,
    sql`with per_member as (
          select source, member_id, sum(amount) as amount, max(amount) as largest
          from (${takingsOf(s)}) p group by source, member_id
        )
        select source, sum(amount)::float8 as amount, coalesce(sum((largest > 0)::int), 0)::int as members
        from per_member group by source having sum(amount) <> 0 order by 1`,
  );
}

/** "For each source, the leads that enquired in the period and how many of them have stage = 'joined'." */
export async function leadsBySource(db: Db, s: Scope): Promise<{ source: string; leads: number; joined: number }[]> {
  return rows(
    db,
    sql`with per_stage as (
          select l.source, l.stage, count(*) as n
          from leads l
          where l.gym_id = ${s.gym}::uuid
            and l.enquired_on::date in (select day from (${daysOf(s)}) d)
            and ${matches(sql`l.source`, s.source)}
          group by l.source, l.stage
        )
        select source::text as source, sum(n)::int as leads,
               coalesce(sum(n) filter (where stage = 'joined'), 0)::int as joined
        from per_stage group by source order by 1`,
  );
}

/**
 * "Joined: plan terms with kind = 'new' and starts_on in the step. Lapsed: plan terms with ends_on in
 * the step and before today, whose member has no plan term that starts later. Cancelled terms count here."
 */
export async function joinedAgainstLapsed(db: Db, s: Scope): Promise<(Step & { joined: number; lapsed: number })[]> {
  return rows(
    db,
    sql`with events as (
          select t.starts as day, 1 as joined, 0 as lapsed
          from (${termsOf(s)}) t
          where t.kind = 'new' and ${termFilters(s)}
          union all
          select t.ends, 0, 1
          from (${termsOf(s)}) t
          where t.ends < ${s.today}::date and t.last_start <= t.starts
            and ${termFilters(s)}
        )
        select ${STEP}, coalesce(sum(joined), 0)::int as joined, coalesce(sum(lapsed), 0)::int as lapsed
        from (${stepDaysOf(s)}) d left join events using (day)
        group by step order by step`,
  );
}

/**
 * "Check-ins whose day is in the period, counted by weekday of day (0 is Sunday) and by the hour of
 * checked_in_at in India. Plan filter: the member's current plan." India is 5 h 30 min (19,800 s)
 * ahead of UTC all year, so the hour is plain arithmetic here.
 */
export async function busyHours(db: Db, s: Scope): Promise<{ weekday: number; hour: number; visits: number }[]> {
  return rows(
    db,
    sql`select (extract(isodow from d.day)::int % 7) as weekday,
               (floor((extract(epoch from a.checked_in_at) + 19800) / 3600)::bigint % 24)::int as hour,
               count(*)::int as visits
        from (${daysOf(s)}) d
        join attendance a on a.day::date = d.day
        join (${membersOf(s)}) m on m.id = a.member_id
        where a.gym_id = ${s.gym}::uuid
          and ${matches(sql`m.plan_id`, s.plan)} and ${matches(sql`m.trainer_id`, s.trainer)} and ${matches(sql`m.source`, s.source)}
        group by 1, 2 order by 1, 2`,
  );
}

// Insights

/**
 * "The last 14 days are today and the 13 days before it. Counted: plan terms that cover today and were not
 * cancelled, of members who also have a plan term covering the first of those 14 days, have no pause that touches
 * those days, and have no check-in on any of those days. Given: how many different members, and the sum of
 * price - discount of those terms. Always as of today. Plan filter: the term's plan." The term that covers the
 * first day may be a cancelled one: it only shows that the member was there.
 */
export async function notVisiting(db: Db, s: Scope): Promise<{ members: number; worth: number }> {
  const [row] = await rows<{ members: number; worth: number }>(
    db,
    sql`with fortnight as (select ${s.today}::date - n as day from generate_series(0, 13) as n),
        terms as (${termsOf(s)}),
        quiet as (
          select member_id from terms where (select min(day) from fortnight) between starts and ends
          except
          select p.member_id from pauses p join fortnight f on f.day between p."from"::date and p."until"::date
          where p.gym_id = ${s.gym}::uuid
          except
          select a.member_id from attendance a join fortnight f on f.day = a.day::date
          where a.gym_id = ${s.gym}::uuid
        )
        select count(distinct t.member_id)::int as members, coalesce(sum(t.price - t.discount), 0)::float8 as worth
        from terms t join quiet using (member_id)
        where ${s.today}::date between t.starts and t.ends and t.cancelled_on is null and ${termFilters(s)}`,
  );
  return row;
}

/**
 * "The members counted in 'Plans ending in 30 days', with price - discount of their latest plan term (greatest
 * ends_on, then greatest starts_on). If that term was cancelled, it is worth nothing here: the money has already
 * gone back. Same filters as 'Plans ending in 30 days'." The member is counted all the same.
 */
export async function endingWorth(db: Db, s: Scope): Promise<{ members: number; worth: number }> {
  const [row] = await rows<{ members: number; worth: number }>(
    db,
    sql`with ranked as (
          select t.member_id, t.ends, t.cancelled_on, t.price - t.discount as worth,
                 row_number() over (partition by t.member_id order by t.ends desc, t.starts desc) as place
          from (${termsOf(s)}) t
        )
        select count(*)::int as members, coalesce(sum(r.worth) filter (where r.cancelled_on is null), 0)::float8 as worth
        from ranked r join (${membersOf(s)}) m on m.id = r.member_id
        where r.place = 1 and r.ends - ${s.today}::date between 0 and 30
          and ${matches(sql`m.plan_id`, s.plan)} and ${matches(sql`m.trainer_id`, s.trainer)} and ${matches(sql`m.source`, s.source)}`,
  );
  return row;
}

/**
 * "Money due on terms sold more than 30 days ago (sold_on < today - 30), and how many different members owe
 * it. Same filters as money due."
 */
export async function oldMoneyDue(db: Db, s: Scope): Promise<{ amount: number; members: number }> {
  const [row] = await rows<{ amount: number; members: number }>(
    db,
    sql`with paid as (
          select membership_id as term, sum(amount) as amount from payments
          where gym_id = ${s.gym}::uuid and membership_id is not null group by membership_id
        ),
        unpaid as (
          select t.member_id, t.price - t.discount - coalesce(paid.amount, 0) as owed
          from (${termsOf(s)}) t left join paid on paid.term = t.id
          where t.cancelled_on is null and ${s.today}::date - t.sold > 30 and ${termFilters(s)}
        )
        select coalesce(sum(owed), 0)::float8 as amount, count(distinct member_id)::int as members
        from unpaid where owed > 0`,
  );
  return row;
}

/**
 * "The renewal rate, worked out for each trainer's members separately (members.trainer_id as recorded now; only
 * staff of this gym). Every filter of the renewal rate applies: date range, plan, source, and trainer, which
 * leaves that one trainer."
 */
export async function renewalByTrainer(db: Db, s: Scope): Promise<{ trainerId: string; trainer: string; ended: number; renewed: number }[]> {
  return rows(
    db,
    sql`with ended as (
          select t.trainer_id, t.last_start > t.starts as renewed
          from (${termsOf(s)}) t
          where t.cancelled_on is null and t.ends between ${s.from}::date and least(${s.to}::date, ${s.today}::date)
            and ${termFilters(s)}
        )
        select u.id::text as "trainerId", u.name as trainer,
               count(*)::int as ended, count(*) filter (where renewed)::int as renewed
        from ended join users u on u.id = ended.trainer_id and u.gym_id = ${s.gym}::uuid
        group by u.id, u.name order by 1`,
  );
}

/** "The day the gym's first plan started (the earliest memberships.starts_on)." */
export async function firstDayOnRecord(db: Db, s: Scope): Promise<Day | null> {
  const [first] = await rows<{ day: Day }>(
    db,
    sql`select starts_on as day from memberships where gym_id = ${s.gym}::uuid order by starts_on::date limit 1`,
  );
  return first?.day ?? null;
}

// Exports: the payments and the leads behind "revenue collected" and "leads".

export async function paymentRows(
  db: Db,
  s: Scope,
): Promise<{ count: number; amount: number; firstDay: Day | null; lastDay: Day | null }> {
  const [row] = await rows<{ count: number; amount: number; firstDay: Day | null; lastDay: Day | null }>(
    db,
    sql`select count(*)::int as count, coalesce(sum(amount), 0)::float8 as amount,
               min(day)::text as "firstDay", max(day)::text as "lastDay"
        from (${takingsOf(s)}) p`,
  );
  return row;
}

export async function leadRows(db: Db, s: Scope): Promise<{ count: number }> {
  const [row] = await rows<{ count: number }>(
    db,
    sql`select count(*)::int as count from leads l
        where l.gym_id = ${s.gym}::uuid and ${matches(sql`l.source`, s.source)}
          and daterange(${s.from}::date, ${s.to}::date, '[]') @> l.enquired_on::date`,
  );
  return row;
}

// What the page says must hold in the stored data

/** "With no filter this equals sum(members.due_amount)", and "stored as members.plan_ends_on". */
export async function storedTotals(db: Db, gym: string): Promise<{ due: number; wrongEnd: number; notOneNew: number }> {
  const [row] = await rows<{ due: number; wrongEnd: number; notOneNew: number }>(
    db,
    sql`select (select coalesce(sum(due_amount), 0)::float8 from members where gym_id = ${gym}::uuid) as due,
               count(*) filter (where m.plan_ends_on is distinct from t.last_end)::int as "wrongEnd",
               count(*) filter (where t.news is distinct from 1)::int as "notOneNew"
        from members m
        left join (select member_id, max(ends_on) as last_end, count(*) filter (where kind = 'new') as news
                   from memberships t where gym_id = ${gym}::uuid and not (${NEVER_RAN}) group by member_id) t on t.member_id = m.id
        where m.gym_id = ${gym}::uuid`,
  );
  return row;
}
