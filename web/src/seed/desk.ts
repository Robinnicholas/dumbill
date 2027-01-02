import * as rules from "../lib/actions.ts";
import { addDays, addMonths, diffDays } from "../lib/dates.ts";
import type { Contact, GymState, Member, Reply, Weekday } from "../lib/types.ts";
import { dayOf, later } from "./clock.ts";
import type { Random } from "./random.ts";
import type {
  MemberRecord, Method, Moment, PaymentRecord, Plan, StaffKey, TermRecord,
} from "./records.ts";

// What staff do at the desk, in memory. Each function here does what the function of the
// same name in src/server/actions.ts does to the database, and the follow-up, pause and
// check-in rules are the same tested ones from src/lib/actions.ts. That way the history
// looks as if the app itself had written it.

/** One member's history so far, and the same member as the follow-up rules see them. */
export interface Life {
  record: MemberRecord;
  state: GymState;
  rng: Random;
}

export interface Person {
  name: string;
  phone: string;
  trainer: StaffKey;
  trainingDays: Weekday[];
  under18: boolean;
  messagesOk: boolean;
}

export function memberOf(life: Life): Member {
  return life.state.members[0];
}

export function latestTerm(life: Life): TermRecord {
  return life.record.terms[life.record.terms.length - 1];
}

function addTerm(life: Life, term: Omit<TermRecord, "id" | "soldOn" | "cancelledOn" | "createdAt" | "updatedAt">, at: Moment): TermRecord {
  const saved = { id: life.rng.uuid(), ...term, soldOn: dayOf(at), cancelledOn: null, createdAt: at, updatedAt: at };
  life.record.terms.push(saved);
  refresh(life);
  return saved;
}

export function join(person: Person, plan: Plan, discount: number, at: Moment, by: StaffKey, rng: Random): Life {
  const today = dayOf(at);
  const id = rng.uuid();
  const record: MemberRecord = {
    id, ...person, joinedOn: today, snoozedUntil: null,
    terms: [], payments: [], visits: [], contacts: [], pauses: [], tasks: [], measurements: [],
    createdAt: at, updatedAt: at,
  };
  const member: Member = {
    id, name: person.name, phone: person.phone, planId: plan.key, trainerId: person.trainer,
    startedOn: today, expiresOn: today, trainingDays: person.trainingDays,
    under18: person.under18, messagesOk: person.messagesOk, dueAmount: 0,
    visits: [], pauses: [], contacts: [], rewardsGiven: [], lifts: {}, measurements: [],
  };
  const life: Life = { record, rng, state: { today, members: [member], enquiries: [], tasks: [], checkins: [] } };
  addTerm(life, { plan, kind: "new", discount, soldBy: by, startsOn: today, endsOn: addMonths(today, plan.months) }, at);
  return life;
}

export function renew(life: Life, plan: Plan, discount: number, at: Moment, by: StaffKey): TermRecord {
  const today = dayOf(at);
  const current = memberOf(life).expiresOn;
  const running = current >= today;
  return addTerm(life, {
    plan, kind: "renewal", discount, soldBy: by,
    startsOn: running ? addDays(current, 1) : today,
    endsOn: addMonths(running ? current : today, plan.months),
  }, at);
}

/** Money for a plan term, or with no term, for something else the gym sold. */
export function pay(
  life: Life, term: TermRecord | null, amount: number, method: Method, at: Moment, by: StaffKey, note: string | null = null,
): PaymentRecord {
  const payment: PaymentRecord = {
    id: life.rng.uuid(), term, kind: term?.kind ?? "other", method, amount, paidAt: at, receivedBy: by, refundOf: null, note,
  };
  life.record.payments.push(payment);
  refresh(life);
  return payment;
}

/** Gives a payment back in full. The "Refund of NL-..." note is added once receipts are numbered. */
export function refund(life: Life, paid: PaymentRecord, endPlan: boolean, at: Moment, by: StaffKey): void {
  life.record.payments.push({ ...paid, id: life.rng.uuid(), amount: -paid.amount, paidAt: at, receivedBy: by, refundOf: paid });
  if (endPlan && paid.term) {
    const today = dayOf(at);
    paid.term.cancelledOn = today;
    if (paid.term.endsOn > today) paid.term.endsOn = paid.term.startsOn > today ? paid.term.startsOn : today;
    paid.term.updatedAt = at;
  }
  refresh(life);
}

export function owed(life: Life, term: TermRecord): number {
  const paid = life.record.payments.filter((p) => p.term === term).reduce((sum, p) => sum + p.amount, 0);
  return Math.max(0, term.plan.price - term.discount - paid);
}

/** The member fields that are worked out from terms and payments, as in src/server/derived.ts. */
function refresh(life: Life): void {
  const { terms } = life.record;
  const member = memberOf(life);
  const dueAmount = terms.filter((t) => !t.cancelledOn).reduce((sum, t) => sum + owed(life, t), 0);
  life.state = { ...life.state, members: [{ ...member, expiresOn: latestTerm(life).endsOn, dueAmount }] };
}

export function pauseFor(life: Life, days: number, at: Moment): void {
  apply(life, at, "desk", (state, id) => rules.pauseMember(state, id, days));
}

export function checkIn(life: Life, at: Moment, by: StaffKey): void {
  apply(life, at, by, (state, id) => rules.checkIn(state, id, at.slice(11, 16)));
}

export function logContact(life: Life, contact: Omit<Contact, "day">, at: Moment, by: StaffKey, taskId?: string): void {
  apply(life, at, by, (state, id) => rules.logContact(state, id, contact, taskId));
}

function recordOutcome(life: Life, reply: Reply, at: Moment, pauseDays?: number): void {
  apply(life, at, "desk", (state, id) => {
    const next = rules.recordReply(state, id, reply, pauseDays);
    return reply === "no-answer" ? rules.tryAgainTomorrow(next, id) : next;
  });
}

/** Applies one of the rule functions and records what it changed, like changeMember on the server. */
function apply(life: Life, at: Moment, by: StaffKey, change: (state: GymState, memberId: string) => GymState): void {
  const { record, rng } = life;
  const today = dayOf(at);
  const was = { ...life.state, today, checkins: [] };
  const now = change(was, record.id);
  const before = was.members[0];
  const after = now.members[0];
  const stamps = { createdAt: at, updatedAt: at };

  const days = diffDays(after.expiresOn, before.expiresOn);
  for (const term of days ? record.terms : []) {
    if (term.cancelledOn || term.endsOn < today) continue;
    if (term.startsOn > today) term.startsOn = addDays(term.startsOn, days);
    term.endsOn = addDays(term.endsOn, days);
    term.updatedAt = at;
  }
  if (after.snoozedUntil !== before.snoozedUntil) {
    record.snoozedUntil = after.snoozedUntil ?? null;
    record.updatedAt = at;
  }

  const old = new Map(record.pauses.map((p) => [p.from, p]));
  record.pauses = after.pauses.map((pause) => {
    const kept = old.get(pause.from);
    if (!kept) return { id: rng.uuid(), ...pause, ...stamps };
    return kept.until === pause.until ? kept : { ...kept, until: pause.until, updatedAt: at };
  });

  const last = record.contacts[record.contacts.length - 1];
  const reply = after.contacts[before.contacts.length - 1]?.reply;
  if (last && reply && reply !== last.reply) {
    last.reply = reply;
    last.updatedAt = at;
  }
  for (const contact of after.contacts.slice(before.contacts.length)) {
    record.contacts.push({
      id: rng.uuid(), day: contact.day, kind: contact.kind, channel: contact.channel,
      step: contact.step ?? null, reply: contact.reply ?? null, by, ...stamps,
    });
  }

  const tasks = now.tasks.map((task) => {
    const known = record.tasks.find((t) => t.id === task.id);
    if (known) {
      if (known.done !== task.done) Object.assign(known, { done: task.done, updatedAt: at });
      return task;
    }
    const id = rng.uuid();
    record.tasks.push({ id, text: task.text, assignee: task.trainerId, createdOn: task.createdOn, done: task.done, ...stamps });
    return { ...task, id };
  });

  if (now.checkins.length > 0) record.visits.push({ id: rng.uuid(), day: today, at, by });
  life.state = { ...now, tasks };
}

/** What the member said, a little while after they were contacted. */
export function replyAfter(life: Life, reply: Reply, contactedAt: Moment, pauseDays?: number): void {
  recordOutcome(life, reply, later(contactedAt, life.rng.whole(4, 75)), pauseDays);
}
