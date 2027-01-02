import { buildAttention, waitingForReply, type AttentionItem } from "../lib/attention.ts";
import { streakOf } from "../lib/streak.ts";
import type { Day } from "../lib/types.ts";
import { rows, sql, type Db } from "../server/db.ts";
import { loadGymState, loadNames } from "../server/state.ts";
import { LEAD_STORIES, MEMBER_STORIES, type Expected } from "./storylines.ts";

// The seed's own guard. It reads back what was written and stops the run, which undoes
// it, if a rule the app relies on is broken or a named person is not where the demo needs them.

type Query = ReturnType<typeof sql>;

/** Each query counts the rows that break the rule. */
function brokenRules(today: Day): [rule: string, count: Query][] {
  const ist = (column: string) => sql.raw(`to_char(${column} at time zone 'Asia/Kolkata', 'YYYY-MM-DD')`);
  const sameGym = (table: string, links: [column: string, target: string][]) =>
    sql.raw(links.map(([column, target]) =>
      `select 1 from ${table} x join ${target} y on y.id = x.${column} where y.gym_id <> x.gym_id`).join(" union all "));
  const stamps = [
    "gyms", "users", "plans", "members", "leads", "memberships", "payments", "attendance", "contacts", "pauses", "tasks", "measurements",
  ].map((table) => `select greatest(created_at, updated_at) as at, updated_at < created_at as backwards from ${table}`).join(" union all ");
  const of = (query: Query) => sql`select count(*)::int as n from (${query}) broken`;

  return [
    ["a record points into the other gym", of(sql`
      ${sameGym("members", [["trainer_id", "users"], ["plan_id", "plans"]])}
      union all ${sameGym("leads", [["owner_id", "users"], ["member_id", "members"]])}
      union all ${sameGym("memberships", [["member_id", "members"], ["plan_id", "plans"], ["sold_by_id", "users"]])}
      union all ${sameGym("payments", [["member_id", "members"], ["membership_id", "memberships"], ["received_by_id", "users"], ["refund_of_id", "payments"]])}
      union all ${sameGym("attendance", [["member_id", "members"], ["by_id", "users"]])}
      union all ${sameGym("contacts", [["member_id", "members"], ["lead_id", "leads"], ["by_id", "users"]])}
      union all ${sameGym("tasks", [["member_id", "members"], ["assignee_id", "users"]])}
      union all ${sameGym("pauses", [["member_id", "members"]])}
      union all ${sameGym("measurements", [["member_id", "members"]])}`)],
    ["something is dated today or later; the history ends yesterday", of(sql`
      select 1 from (${sql.raw(stamps)}) s where ${ist("s.at")} >= ${today} or s.backwards
      union all select 1 from attendance where ${ist("checked_in_at")} >= ${today}
      union all select 1 from payments where ${ist("paid_at")} >= ${today}`)],
    ["a check-in's day is not the India day of its time", of(sql`select 1 from attendance where day <> ${ist("checked_in_at")}`)],
    ["a phone number is not ten digits starting with 5", of(sql`
      select phone from members where phone !~ '^5[0-9]{9}$' union all select phone from leads where phone !~ '^5[0-9]{9}$'`)],
    ["receipts are not numbered in the order the money came in", of(sql`
      select 1 from (select p.receipt_number, g.receipt_prefix || '-' || lpad((row_number() over (partition by p.gym_id order by p.paid_at, p.receipt_number))::text, 6, '0') as expected
                     from payments p join gyms g on g.id = p.gym_id) r where r.receipt_number <> r.expected`)],
    ["a gym's next receipt number is not the next free one", of(sql`
      select 1 from gyms g where g.next_receipt <> 1 + (select count(*) from payments p where p.gym_id = g.id)`)],
    ["a payment was taken before its plan term was sold, or by another member", of(sql`
      select 1 from payments p join memberships t on t.id = p.membership_id where ${ist("p.paid_at")} < t.sold_on or p.member_id <> t.member_id`)],
    ["a plan term is overpaid, or not at the plan's price", of(sql`
      select 1 from memberships t join plans pl on pl.id = t.plan_id
      where t.price <> pl.price or t.price - t.discount < coalesce((select sum(amount) from payments p where p.membership_id = t.id), 0)`)],
    ["a refund does not give back its payment in full", of(sql`
      select 1 from payments r left join payments p on p.id = r.refund_of_id
      where (r.amount < 0 or r.refund_of_id is not null)
        and (p.id is null or r.amount <> -p.amount or r.note <> 'Refund of ' || p.receipt_number or r.paid_at <= p.paid_at)`)],
    ["a member does not have exactly one first term, starting the day they joined", of(sql`
      select 1 from members m where (select count(*) from memberships t where t.member_id = m.id and t.kind = 'new') <> 1
        or not exists (select 1 from memberships t where t.member_id = m.id and t.kind = 'new' and t.starts_on = m.joined_on)`)],
    ["a renewal does not start where the desk would have started it", of(sql`
      select 1 from (select *, lag(ends_on) over (partition by member_id order by starts_on) as previous from memberships) t
      where (t.previous is null) <> (t.kind = 'new') or t.starts_on <> case
        when t.previous >= t.sold_on then to_char(t.previous::date + 1, 'YYYY-MM-DD') else t.sold_on end`)],
    ["a term does not end after its months and its paused days", of(sql`
      select 1 from memberships t join plans pl on pl.id = t.plan_id
      cross join lateral (select case when t.starts_on = t.sold_on then t.starts_on::date else t.starts_on::date - 1 end as base) b
      where t.cancelled_on is null and t.ends_on::date <> (b.base + make_interval(months => pl.months::int))::date
        + coalesce((select sum(p.until::date - p."from"::date + 1) from pauses p
                    where p.member_id = t.member_id and p."from" between t.starts_on and t.ends_on), 0)::int`)],
    ["a check-in falls inside a pause, or long after the plan ended", of(sql`
      select 1 from attendance a where exists (select 1 from pauses p where p.member_id = a.member_id and a.day between p."from" and p.until)
        or not exists (select 1 from memberships t where t.member_id = a.member_id and a.day >= t.starts_on and a.day::date <= t.ends_on::date + 2)`)],
    ["a joined lead and its member do not match", of(sql`
      select 1 from leads l left join members m on m.id = l.member_id
      where (l.stage = 'joined') <> (l.member_id is not null)
        or (m.id is not null and (m.phone <> l.phone or m.name <> l.name or m.joined_on <> l.closed_on))`)],
    ["a lead's dates do not fit its stage", of(sql`
      select 1 from leads where (stage in ('joined', 'lost')) <> (closed_on is not null) or (stage = 'lost') <> (lost_reason is not null)
        or (stage = 'new') <> (contacted_on is null) or (stage = 'trial' and trial_on is null) or contacted_on < enquired_on or closed_on < contacted_on`)],
    ["an under-18 was measured or chased about missed days", of(sql`
      select 1 from measurements x join members m on m.id = x.member_id where m.under18
      union all select 1 from contacts c join members m on m.id = c.member_id
        where m.under18 and c.kind in ('missed', 'week', 'call', 'manager')`)],
    ["somebody who did not agree to messages was messaged", of(sql`
      select 1 from contacts c join members m on m.id = c.member_id where not m.messages_ok and c.channel = 'message'`)],
  ];
}

export async function checkDemo(db: Db, gymId: string, today: Day): Promise<void> {
  const problems: string[] = [];
  for (const [rule, query] of brokenRules(today)) {
    const [{ n }] = await rows<{ n: number }>(db, query);
    if (n > 0) problems.push(`${rule} (${n})`);
  }

  const [size] = await rows<{ members: number; leads: number; late: number }>(
    db,
    sql`select (select count(*)::int from members where gym_id = ${gymId}) as members,
               (select count(*)::int from leads where gym_id = ${gymId}) as leads,
               (select count(*)::int from attendance a where a.gym_id = ${gymId} and not exists
                 (select 1 from memberships t where t.member_id = a.member_id and a.day between t.starts_on and t.ends_on)) as late`,
  );
  if (size.members < 250 || size.members > 300) problems.push(`${size.members} members, expected 250 to 300`);
  if (size.leads < 400) problems.push(`${size.leads} leads, expected at least 400`);
  if (size.late > 60) problems.push(`${size.late} check-ins after a plan ended, expected a few`);

  const state = await loadGymState(db, gymId, today);
  const items = buildAttention(state, await loadNames(db, gymId));
  // About 35 on a usual day. Far outside that, the front desk could not work through it, or has nothing to show.
  if (items.length < 20 || items.length > 55) problems.push(`${items.length} rows on today's follow-up list`);

  const byPhone = new Map(items.map((item) => [item.phone, item]));
  for (const { name, phone, expect } of [...MEMBER_STORIES, ...LEAD_STORIES]) {
    const found = byPhone.get(phone);
    if (place(found) !== place(expect)) problems.push(`${name} should be "${place(expect)}" today but is "${place(found)}"`);
  }

  const person = (name: string) => state.members.find((m) => m.name === name);
  if (!waitingForReply(state).some((m) => m.name === "Nandini Bose")) problems.push("Nandini Bose is not waiting for a reply");
  if (!person("Lakshmi Menon")?.pauses.some((p) => p.from <= today && today <= p.until)) problems.push("Lakshmi Menon is not paused");
  const deepa = person("Deepa Lal");
  if (!deepa || streakOf(deepa, today).weeks < 20) problems.push("Deepa Lal is not on a long streak");

  if (problems.length > 0) throw new Error(`The demo data is not right, so nothing was changed:\n- ${problems.join("\n- ")}`);
}

/** Where somebody stands on the list, in a form that is easy to compare and to read in an error. */
function place(item: Expected | AttentionItem | undefined): string {
  return item ? [item.kind, item.step, `${item.weight} plate`].filter(Boolean).join(", ") : "not on the list";
}
