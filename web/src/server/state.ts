import type { Names } from "../lib/attention.ts";
import { addDays } from "../lib/dates.ts";
import type {
  Contact,
  ContactKind,
  Day,
  Enquiry,
  EnquirySource,
  GymState,
  Member,
  Reply,
  Weekday,
} from "../lib/types.ts";
import { rows, sql, type Db } from "./db.ts";
import { TERM_COUNTS } from "./derived.ts";

// The follow-up rules in src/lib work on a GymState. This file builds one from the
// database, so the back office uses the same tested rules as the browser prototype.

const RULE_KINDS = ["missed", "week", "call", "manager", "expiry", "dues", "task"];

const SOURCE_LABELS: Record<string, EnquirySource> = {
  "walk-in": "Walk-in",
  website: "Website",
  phone: "Phone",
  instagram: "Instagram",
  referral: "Referral",
  google: "Google",
};

interface MemberRow {
  id: string;
  name: string;
  phone: string;
  plan_id: string | null;
  trainer_id: string;
  joined_on: Day;
  plan_ends_on: Day | null;
  training_days: string[];
  under18: boolean | null;
  messages_ok: boolean | null;
  due_amount: number;
  snoozed_until: Day | null;
}

/**
 * The gym as the rules see it on this day. With `memberId`, only that member is loaded.
 * Without it, every member who could appear on a list: plan current or ended in the
 * last 14 days, money due, an open task, or a follow-up about missed days in the last 30 days.
 */
export async function loadGymState(db: Db, gymId: string, today: Day, memberId?: string): Promise<GymState> {
  const one = memberId ?? null;
  const memberRows = await rows<MemberRow>(
    db,
    sql`
    select m.id, m.name, m.phone, m.plan_id, m.trainer_id, m.joined_on, m.plan_ends_on,
           m.under18, m.messages_ok, m.due_amount::int as due_amount, m.snoozed_until,
           coalesce((select array_agg(d.value::text order by d."order")
                     from members_training_days d where d.parent_id = m.id), '{}') as training_days
    from members m
    where m.gym_id = ${gymId}
      and case when ${one}::uuid is not null then m.id = ${one}::uuid
          else m.plan_ends_on >= to_char(${today}::date - 14, 'YYYY-MM-DD')
            or m.due_amount > 0
            or exists (select 1 from tasks t where t.member_id = m.id and not coalesce(t.done, false))
            or exists (select 1 from contacts c where c.member_id = m.id
                       and c.kind::text in ('missed', 'week', 'call', 'manager')
                       and c.day >= to_char(${today}::date - 30, 'YYYY-MM-DD'))
          end
    order by m.name`,
  );
  const ids = memberRows.map((m) => m.id);
  const inList = sql`(${ids.length ? sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `) : sql`null`})`;

  // One query at a time: inside a transaction they all share a single connection.
  const visitRows = await rows<{ member_id: string; day: Day; time: string }>(
    db,
    sql`select member_id, day, to_char(checked_in_at at time zone 'Asia/Kolkata', 'HH24:MI') as time
        from attendance where gym_id = ${gymId} and member_id in ${inList} order by day`,
  );
  const pauseRows = await rows<{ member_id: string; from: Day; until: Day }>(
    db,
    sql`select member_id, "from", until from pauses
        where gym_id = ${gymId} and member_id in ${inList} order by "from"`,
  );
  const contactRows = await rows<{
    member_id: string;
    day: Day;
    kind: string;
    channel: "message" | "call";
    step: string | null;
    reply: Reply | null;
  }>(
    db,
    sql`select member_id, day, kind::text, channel::text, step, reply::text from contacts
        where gym_id = ${gymId} and member_id in ${inList} order by day, created_at`,
  );
  const termRows = await rows<{ member_id: string; starts_on: Day; ends_on: Day; sold_on: Day; owing: boolean }>(
    db,
    sql`select t.member_id, t.starts_on, t.ends_on, t.sold_on,
               t.cancelled_on is null
                 and t.price - t.discount - coalesce((select sum(p.amount) from payments p where p.membership_id = t.id), 0) > 0 as owing
        from memberships t
        where t.gym_id = ${gymId} and t.member_id in ${inList} and ${TERM_COUNTS}
        order by t.starts_on`,
  );
  const taskRows = await rows<{ id: string; member_id: string; text: string; assignee_id: string; created_on: Day }>(
    db,
    sql`select id, member_id, text, assignee_id, created_on from tasks
        where gym_id = ${gymId} and member_id in ${inList} and not coalesce(done, false) order by created_on`,
  );
  const leadRows = memberId
    ? []
    : await rows<{
        id: string;
        name: string;
        phone: string;
        goal: string | null;
        source: string;
        enquired_on: Day;
        follow_up_on: Day | null;
        trial_on: Day | null;
      }>(
        db,
        sql`select id, name, phone, goal::text, source::text, enquired_on, follow_up_on, trial_on from leads
            where gym_id = ${gymId} and stage in ('new', 'contacted', 'trial')
              and coalesce(follow_up_on, enquired_on) <= ${today}
            order by enquired_on desc`,
      );

  const members: Member[] = memberRows.map((m) => ({
    id: m.id,
    name: m.name,
    phone: m.phone,
    planId: m.plan_id ?? "",
    trainerId: m.trainer_id,
    startedOn: m.joined_on,
    // A member with no plan term yet counts as ended before they started.
    expiresOn: m.plan_ends_on ?? "0000-00-00",
    trainingDays: m.training_days.map(Number) as Weekday[],
    under18: m.under18 === true,
    messagesOk: m.messages_ok === true,
    dueAmount: m.due_amount,
    visits: [],
    pauses: [],
    contacts: [],
    snoozedUntil: m.snoozed_until ?? undefined,
    rewardsGiven: [],
    lifts: {},
    measurements: [],
  }));
  const byId = new Map(members.map((m) => [m.id, m]));

  const coveredUntil = new Map<string, Day>();
  for (const term of termRows) {
    const member = byId.get(term.member_id);
    if (!member) continue;
    // A term that starts after the one before it ended, with days between, begins a new run.
    const until = coveredUntil.get(member.id);
    if (!until || term.starts_on > addDays(until, 1)) member.coveredFrom = term.starts_on;
    if (!until || term.ends_on > until) coveredUntil.set(member.id, term.ends_on);
    if (term.owing && (!member.dueSince || term.sold_on < member.dueSince)) member.dueSince = term.sold_on;
  }

  for (const v of visitRows) byId.get(v.member_id)?.visits.push(v.day);
  for (const p of pauseRows) byId.get(p.member_id)?.pauses.push({ from: p.from, until: p.until });
  for (const c of contactRows) {
    if (!RULE_KINDS.includes(c.kind)) continue;
    const contact: Contact = { day: c.day, kind: c.kind as ContactKind, channel: c.channel };
    if (c.step) contact.step = c.step;
    if (c.reply) contact.reply = c.reply;
    byId.get(c.member_id)?.contacts.push(contact);
  }

  const enquiries: Enquiry[] = leadRows.map((lead) => ({
    id: lead.id,
    name: lead.name,
    phone: lead.phone,
    goal: lead.goal ?? "General fitness",
    source: SOURCE_LABELS[lead.source] ?? "Walk-in",
    createdOn: lead.enquired_on,
    followUpOn: lead.follow_up_on ?? lead.enquired_on,
    trialOn: lead.trial_on ?? undefined,
    status: "open",
  }));

  return {
    today,
    members,
    enquiries,
    tasks: taskRows.map((t) => ({
      id: t.id,
      memberId: t.member_id,
      text: t.text,
      trainerId: t.assignee_id,
      createdOn: t.created_on,
      done: false,
    })),
    checkins: visitRows
      .filter((v) => v.day === today)
      .map((v) => ({ memberId: v.member_id, day: v.day, time: v.time }))
      .sort((a, b) => b.time.localeCompare(a.time)),
  };
}

/** The gym's name and its staff, for the wording of reasons and messages. */
export async function loadNames(db: Db, gymId: string): Promise<Names> {
  const [gym] = await rows<{ name: string }>(db, sql`select name from gyms where id = ${gymId}`);
  const staff = await rows<{ id: string; name: string }>(db, sql`select id, name from users where gym_id = ${gymId}`);
  const names = new Map(staff.map((person) => [person.id, person.name]));
  return {
    gym: gym?.name ?? "the gym",
    trainer: (id) => ({ id, name: names.get(id) ?? "Trainer" }),
  };
}
