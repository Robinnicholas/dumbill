// What must be true of every row of the demo data. Each query lists the rows that break
// its rule, over both gyms, and is written from what src/server/actions.ts and the
// collection hooks do, not from the seed. $1 is the day the demo was seeded for.

const india = (column: string) => `to_char(${column} at time zone 'Asia/Kolkata', 'YYYY-MM-DD')`;

/** Every column that points at another record, and the table it points into. */
const LINKS: Record<string, Record<string, string>> = {
  users: {},
  plans: {},
  members: { trainer_id: "users", plan_id: "plans" },
  leads: { owner_id: "users", member_id: "members" },
  memberships: { member_id: "members", plan_id: "plans", sold_by_id: "users" },
  payments: { member_id: "members", membership_id: "memberships", received_by_id: "users", refund_of_id: "payments" },
  attendance: { member_id: "members", by_id: "users" },
  contacts: { member_id: "members", lead_id: "leads", by_id: "users" },
  pauses: { member_id: "members" },
  tasks: { member_id: "members", assignee_id: "users" },
  measurements: { member_id: "members" },
};

/** The days things happened on. Ends, follow-ups and trials may lie ahead; these may not. */
const PAST_DAYS: Record<string, string[]> = {
  members: ["joined_on", "last_visit_on"],
  leads: ["enquired_on", "contacted_on", "closed_on"],
  memberships: ["sold_on", "cancelled_on"],
  attendance: ["day"],
  contacts: ["day"],
  pauses: ["from"],
  tasks: ["created_on"],
  measurements: ["day"],
};

/** The day each kind of row was made, which its created_at has to agree with. */
const MADE_ON: Record<string, string> = {
  members: "joined_on", leads: "enquired_on", memberships: "sold_on", payments: india("paid_at"), attendance: "day",
  contacts: "day", pauses: '"from"', tasks: "created_on", measurements: "day",
};

const all = (queries: string[]) => queries.join("\nunion all\n");

/** Terms with the one before them, and the days they were paused for. */
const TERMS = `(
  select t.*, pl.months::int as months,
         lag(t.ends_on) over (partition by t.member_id order by t.starts_on, t.ends_on) as previous,
         coalesce((select sum(p.until::date - p."from"::date + 1) from pauses p
                   where p.member_id = t.member_id and p."from" between t.starts_on and t.ends_on), 0)::int as paused
  from memberships t join plans pl on pl.id = t.plan_id)`;

export const RULES: Record<string, string> = {
  "every record belongs to the same gym as the records it points at": all(
    Object.entries(LINKS).flatMap(([table, links]) =>
      Object.entries(links).map(([column, target]) =>
        `select '${table}.${column}' as link, x.id from ${table} x join ${target} y on y.id = x.${column} where y.gym_id <> x.gym_id`)),
  ),
  "a gym has one member per phone number": `select gym_id, phone from members group by 1, 2 having count(*) > 1`,
  "a member has one check-in per day": `select member_id, day from attendance group by 1, 2 having count(*) > 1`,
  "phone numbers are ten digits and start with 5, so they reach nobody": `
    select name, phone from members where phone !~ '^5[0-9]{9}$' union all select name, phone from leads where phone !~ '^5[0-9]{9}$'`,

  "receipts are numbered 1, 2, 3 in the order the money came in": `
    select * from (
      select p.receipt_number, p.paid_at,
             g.receipt_prefix || '-' || lpad((row_number() over (partition by p.gym_id order by p.paid_at, p.receipt_number))::text, 6, '0') as expected
      from payments p join gyms g on g.id = p.gym_id) r
    where receipt_number <> expected`,
  "the gym's counter stands at the next free receipt number": `
    select g.name, g.next_receipt from gyms g
    where g.next_receipt <> 1 + (select max(split_part(p.receipt_number, '-', 2)::int) from payments p where p.gym_id = g.id)`,

  "a check-in's day is the India day of its time": `select id, day, checked_in_at from attendance where day <> ${india("checked_in_at")}`,
  "nothing has happened yet on the day of the demo, or later": all([
    ...Object.entries(PAST_DAYS).flatMap(([table, columns]) =>
      columns.map((column) => `select '${table}.${column}' as what, id from ${table} where "${column}" >= $1`)),
    ...["gyms", ...Object.keys(LINKS)].map((table) =>
      `select '${table} stamps' as what, id from ${table} where greatest(created_at, updated_at) >= $1::timestamp at time zone 'Asia/Kolkata'`),
  ]),
  "a row was made on the day it is about, and not changed before that": all([
    ...Object.entries(MADE_ON).map(([table, day]) =>
      `select '${table}' as what, id from ${table} where ${india("created_at")} <> ${day} or updated_at < created_at`),
    `select 'gym set up after its first member', g.id from gyms g
       where g.created_at > (select min(created_at) from members m where m.gym_id = g.id)`,
    `select 'staff added after the first member', u.id from users u
       where u.created_at > (select min(created_at) from members m where m.gym_id = u.gym_id)`,
  ]),

  "no payment is older than its plan term, or made by somebody else": `
    select p.receipt_number from payments p join memberships t on t.id = p.membership_id
    where ${india("p.paid_at")} < t.sold_on or p.member_id <> t.member_id or p.kind::text <> t.kind::text`,
  "a payment without a plan term is another sale, and says what was sold": `
    select receipt_number from payments
    where (membership_id is null) <> (kind = 'other') or (kind = 'other' and coalesce(note, '') = '')
      or amount = 0 or amount <> round(amount)`,
  "terms are sold at the plan's price and never overpaid": `
    select t.id, t.price, t.discount, paid.amount from memberships t
    join plans pl on pl.id = t.plan_id
    cross join lateral (select coalesce(sum(amount), 0) as amount from payments p where p.membership_id = t.id) paid
    where t.price <> pl.price or t.discount < 0 or paid.amount < 0 or paid.amount > t.price - t.discount`,
  "a refund gives back one whole payment, once, afterwards": `
    select r.receipt_number from payments r left join payments p on p.id = r.refund_of_id
    where ((r.amount < 0 or r.refund_of_id is not null)
      and (p.id is null or p.amount <= 0 or r.amount <> -p.amount or r.member_id <> p.member_id
           or r.membership_id is distinct from p.membership_id or r.kind <> p.kind or r.method <> p.method
           or r.paid_at <= p.paid_at or r.note is distinct from 'Refund of ' || p.receipt_number))
      or (select count(*) from payments other where other.refund_of_id = r.id) > 1`,
  "only the desk sells and takes money, and only an owner or manager refunds": `
    select 'sold' as what, t.id from memberships t left join users u on u.id = t.sold_by_id where u.role is null or u.role = 'trainer'
    union all
    select 'received', p.id from payments p left join users u on u.id = p.received_by_id
    where u.role is null or u.role = 'trainer' or (p.amount < 0 and u.role not in ('owner', 'manager'))`,

  "a member has one first term, and it starts the day they joined": `
    select m.name from members m
    where (select array_agg(t.starts_on) from memberships t where t.member_id = m.id and t.kind = 'new') is distinct from array[m.joined_on]
      or exists (select 1 from memberships t where t.member_id = m.id and t.starts_on < m.joined_on)`,
  "a member's terms do not overlap, and each starts where the desk would have started it": `
    select t.id, t.kind, t.sold_on, t.starts_on, t.previous from ${TERMS} t
    where (t.previous is null) <> (t.kind = 'new') or t.starts_on <= t.previous
      or t.starts_on <> case when t.previous >= t.sold_on then to_char(t.previous::date + 1, 'YYYY-MM-DD') else t.sold_on end`,
  "a term lasts its months and its paused days": `
    select t.id, t.starts_on, t.ends_on, t.paused from ${TERMS} t
    where t.cancelled_on is null and t.ends_on::date <>
      ((case when t.starts_on = t.sold_on then t.starts_on::date else t.starts_on::date - 1 end) + make_interval(months => t.months))::date + t.paused`,
  "a cancelled term ends that day or earlier, with its payment refunded": `
    select t.id from memberships t where t.cancelled_on is not null and (t.ends_on > t.cancelled_on or t.cancelled_on < t.sold_on
      or not exists (select 1 from payments p where p.membership_id = t.id and p.amount < 0 and ${india("p.paid_at")} = t.cancelled_on))`,
  "a pause lies inside one plan term, and two never overlap": `
    select p.id, p."from", p.until from pauses p
    where p.until < p."from"
      or not exists (select 1 from memberships t where t.member_id = p.member_id and p."from" >= t.starts_on and p.until <= t.ends_on)
      or exists (select 1 from pauses q where q.member_id = p.member_id and q.id <> p.id and q."from" <= p.until and p."from" <= q.until)`,
  "nobody checks in during a pause, or more than two days after their plan ended": `
    select a.id, a.day from attendance a
    where exists (select 1 from pauses p where p.member_id = a.member_id and a.day between p."from" and p.until)
      or not exists (select 1 from memberships t where t.member_id = a.member_id
                     and a.day >= t.starts_on and a.day::date <= coalesce(t.cancelled_on, t.ends_on)::date + 2)`,
  "check-ins and money fall inside opening hours": `
    select what, at from (
      select 'check-in' as what, checked_in_at at time zone 'Asia/Kolkata' as at from attendance
      union all select 'payment', paid_at at time zone 'Asia/Kolkata' from payments) x
    where at::time < case when extract(dow from at) = 0 then time '06:00' else time '05:30' end
       or at::time > case when extract(dow from at) = 0 then time '12:00' else time '22:00' end`,

  "a joined lead leads to the member with that name and number, who joined that day": `
    select l.name, l.stage from leads l left join members m on m.id = l.member_id
    where (l.stage = 'joined') <> (l.member_id is not null)
      or (m.id is not null and (m.phone <> l.phone or m.name <> l.name or m.joined_on <> l.closed_on))`,
  "nobody is an open or lost lead and a member, or a lead twice": `
    select l.name from leads l join members m on m.gym_id = l.gym_id and m.phone = l.phone where l.member_id is distinct from m.id
    union all select min(name) from leads group by gym_id, phone having count(*) > 1`,
  "a member came from one lead at most": `select member_id from leads where member_id is not null group by 1 having count(*) > 1`,
  "a lead's dates fit its stage": `
    select name, stage, contacted_on, closed_on from leads
    where (stage in ('joined', 'lost')) <> (closed_on is not null) or (stage = 'lost') <> (lost_reason is not null)
      or (stage = 'new') <> (contacted_on is null) or (stage = 'trial' and trial_on is null)
      or contacted_on < enquired_on or closed_on < contacted_on or trial_on < enquired_on or follow_up_on < enquired_on`,
  "a lead was first contacted on the day of its first follow-up, or when it was moved on": `
    select l.name, l.contacted_on from leads l
    cross join lateral (select min(day) as first, max(day) as last from contacts c where c.lead_id = l.id) c
    where c.first is not null and l.contacted_on <> c.first
      or c.first is null and l.contacted_on is not null and l.contacted_on is distinct from l.closed_on
      or c.last > l.closed_on`,

  "a follow-up is about one member or one lead, in the form the app logs it": `
    select id, kind, step from contacts
    where (member_id is null) = (lead_id is null) or by_id is null or (lead_id is not null) <> (kind = 'enquiry')
      or (kind = 'expiry') <> (step is not null) or step not in ('7', '3', '0', 'after') or (lead_id is not null and reply is not null)`,
  "under-18s are not chased or measured, and nobody is messaged without consent": `
    select m.name from contacts c join members m on m.id = c.member_id
    where (m.under18 and c.kind in ('missed', 'week', 'call', 'manager')) or (not m.messages_ok and c.channel = 'message')
    union all select m.name from measurements x join members m on m.id = x.member_id where m.under18`,
  "a message about a missed day goes out at most once a week, whatever came of the last one": `
    select m.name, a.day, b.day as again from contacts a join contacts b on b.member_id = a.member_id and b.created_at > a.created_at
    join members m on m.id = a.member_id
    where a.kind = 'missed' and b.kind = 'missed' and a.channel = 'message' and b.channel = 'message' and b.day::date - a.day::date < 7`,
  "after two messages about missed days in 30 days, staff ring": `
    select m.name, c.day from contacts c join members m on m.id = c.member_id
    where c.kind in ('missed', 'week', 'call', 'manager') and c.channel = 'message' and (
      select count(*) from contacts e where e.member_id = c.member_id and e.created_at < c.created_at and e.channel = 'message'
        and e.kind in ('missed', 'week', 'call', 'manager') and c.day::date - e.day::date < 30) >= 2`,
  "only a call can go unanswered": `select id, day from contacts where reply = 'no-answer' and channel <> 'call'`,
  "a call-back task follows a reply asking for one, and a done one was called": `
    select t.id from tasks t join members m on m.id = t.member_id
    where t.text <> 'Asked for a call back.'
      or not exists (select 1 from contacts c where c.member_id = t.member_id and c.reply = 'call-me' and c.day = t.created_on)
      or t.done <> exists (select 1 from contacts c where c.member_id = t.member_id and c.kind = 'task' and c.created_at > t.created_at)`,
  "a snooze comes from a reply, and a visit clears it": `
    select m.name, m.snoozed_until from members m where m.snoozed_until is not null and not exists (
      select 1 from contacts c where c.member_id = m.id
        and ((c.reply = 'coming' and m.snoozed_until = to_char(c.day::date + 3, 'YYYY-MM-DD')) or (c.reply = 'no-answer' and m.snoozed_until = c.day))
        and not exists (select 1 from attendance a where a.member_id = m.id and a.checked_in_at > c.created_at))`,

  "members have at least one training day, each once, numbered from 1": `
    select m.name from members m left join members_training_days d on d.parent_id = m.id
    group by m.id, m.name having count(d.id) = 0 or count(distinct d.value) <> count(d.id)
      or min(d."order") <> 1 or max(d."order") <> count(d.id)`,
  "plan, end date, money due and last visit are what their records say": `
    select m.name from members m
    cross join lateral (select t.plan_id, t.ends_on from memberships t where t.member_id = m.id order by t.ends_on desc, t.starts_on desc limit 1) latest
    where m.plan_id is distinct from latest.plan_id or m.plan_ends_on is distinct from latest.ends_on
      or m.last_visit_on is distinct from (select max(day) from attendance a where a.member_id = m.id)
      or m.due_amount is distinct from coalesce((
        select sum(greatest(0, t.price - t.discount - coalesce((select sum(p.amount) from payments p where p.membership_id = t.id), 0)))
        from memberships t where t.member_id = m.id and t.cancelled_on is null), 0)
    union all select m.name from members m where not exists (select 1 from memberships t where t.member_id = m.id)`,
};
