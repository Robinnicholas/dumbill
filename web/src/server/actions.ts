import type { PayloadRequest, Where } from "payload";
import { ALL_ROLES, DESK_ROLES, gymIdOf, hasRole, MONEY_ROLES, type Role } from "../access/gym.ts";
import { rupees } from "../config/gym.ts";
import * as rules from "../lib/actions.ts";
import { ABSENCE_KINDS, isPaused } from "../lib/attention.ts";
import { addDays, addMonths, diffDays, longDay } from "../lib/dates.ts";
import { indiaDay, indiaTime } from "../lib/india.ts";
import type { ContactKind, Day, GymState, Member, Reply, Weekday } from "../lib/types.ts";
import { isUuid } from "../lib/uuid.ts";
import { whatsappBlock } from "../lib/whatsapp.ts";
import type { User } from "../payload-types.ts";
import { inTransaction, rows, sql, type Db } from "./db.ts";
import { refreshMembers } from "./derived.ts";
import { flag, oneOf, optionalText, record, Refused, text, whole } from "./input.ts";
import { whoHasPhone } from "./phones.ts";
import { markOf, savedBefore, type RequestMark } from "./repeats.ts";
import { loadGymState } from "./state.ts";

// Everything that changes more than one record happens here, each in one transaction.
// The endpoints in endpoints.ts are thin wrappers, and the tests call these directly.
// Each function checks the caller's role itself and takes the gym from the signed-in user.

const METHODS = ["cash", "upi", "card", "bank"] as const;
const REPLIES = ["coming", "pause", "call-me", "no-answer"] as const;
const CONTACT_KINDS = ["missed", "week", "call", "manager", "expiry", "dues", "task", "enquiry", "other"] as const;
const CHANNELS = ["message", "call"] as const;
const MAX_RUPEES = 10_000_000;

export interface Ctx {
  req: PayloadRequest;
  user: User;
  gymId: string;
  /** The moment the action happens. Tests pass their own to stand either side of midnight. */
  now: Date;
  /** The calendar day in India at that moment. */
  today: Day;
}

export function contextOf(req: PayloadRequest, now: Date = new Date()): Ctx {
  if (!hasRole(req.user, ALL_ROLES)) throw new Refused(401, "Sign in first.");
  return { req, user: req.user, gymId: gymIdOf(req.user), now, today: indiaDay(now) };
}

function allow(ctx: Ctx, roles: readonly Role[]): void {
  if (!hasRole(ctx.user, roles)) throw new Refused(403, "Your role cannot do this.");
}

/** Locks the member's row, so two people acting on one member take turns. Order of locks: see locks.ts. */
async function lockMember(db: Db, ctx: Ctx, memberId: string): Promise<void> {
  const found = await rows(db, sql`select id from members where id = ${memberId}::uuid and gym_id = ${ctx.gymId} for update`);
  if (found.length === 0) throw new Refused(404, "No such member in this gym.");
  // What follows counts from the member's end date and dues, so these must say what the records behind them say.
  await refreshMembers(db, ctx.gymId, memberId);
}

function uuid(value: unknown, what: string): string {
  const id = text(value, what, 36);
  if (!isUuid(id)) throw new Refused(400, `${what} is not valid.`);
  return id;
}

/**
 * Applies one of the tested rule functions from src/lib/actions.ts to a member and
 * saves whatever it changed: pauses, the plan's end date, contacts, tasks, check-ins.
 */
async function changeMember(
  ctx: Ctx,
  memberId: string,
  change: (state: GymState, member: Member) => GymState,
): Promise<{ before: Member; planEndsOn: Day }> {
  return inTransaction(ctx.req, async (db) => {
    await lockMember(db, ctx, memberId);
    const state = await loadGymState(db, ctx.gymId, ctx.today, memberId);
    const before = state.members[0];
    await saveChanges(ctx, db, state, change(state, before));
    await refreshMembers(db, ctx.gymId, memberId);
    return { before, planEndsOn: await planEnd(db, memberId) };
  });
}

/** The last day of the member's latest plan, or a day before all others when they never had one. */
async function planEnd(db: Db, memberId: string): Promise<Day> {
  const [member] = await rows<{ day: Day | null }>(db, sql`select plan_ends_on as day from members where id = ${memberId}::uuid`);
  return member.day ?? "0000-00-00";
}

/**
 * Moves a member's plan by this many days, for a pause or an early return: the end of the term that is running, and
 * both ends of every term after it, so that they still follow each other.
 */
async function movePlan(db: Db, ctx: Ctx, memberId: string, days: number): Promise<void> {
  const current = sql`member_id = ${memberId}::uuid and cancelled_on is null and ends_on >= ${ctx.today}`;
  const running = await rows(db, sql`select 1 from memberships where ${current} and starts_on <= ${ctx.today}`);
  if (running.length === 0) {
    if (days > 0) throw new Refused(409, "The plan running today was ended by a refund, so it cannot be paused.");
    // The pause was on a plan that has since been refunded. A new plan never had these days added.
    return;
  }
  const moved = (column: "starts_on" | "ends_on") => sql`to_char(${sql.identifier(column)}::date + ${days}::int, 'YYYY-MM-DD')`;
  await rows(
    db,
    sql`update memberships
        set starts_on = case when starts_on > ${ctx.today} then ${moved("starts_on")} else starts_on end,
            ends_on = ${moved("ends_on")}, updated_at = now()
        where ${current}`,
  );
}

async function saveChanges(ctx: Ctx, db: Db, was: GymState, now: GymState): Promise<void> {
  const { payload } = ctx.req;
  const write = { req: ctx.req, overrideAccess: true } as const;
  const before = was.members[0];
  const after = now.members[0];
  const member = before.id;

  if (after.expiresOn !== before.expiresOn) await movePlan(db, ctx, member, diffDays(after.expiresOn, before.expiresOn));

  if (after.snoozedUntil !== before.snoozedUntil) {
    await payload.update({ collection: "members", id: member, data: { snoozedUntil: after.snoozedUntil ?? null }, ...write });
  }

  for (const pause of before.pauses) {
    const kept = after.pauses.find((p) => p.from === pause.from);
    if (kept?.until === pause.until) continue;
    const where: Where = { and: [{ member: { equals: member } }, { from: { equals: pause.from } }] };
    if (kept) await payload.update({ collection: "pauses", where, data: { until: kept.until }, ...write });
    else await payload.delete({ collection: "pauses", where, ...write });
  }
  for (const pause of after.pauses) {
    if (before.pauses.some((p) => p.from === pause.from)) continue;
    await payload.create({ collection: "pauses", data: { gym: ctx.gymId, member, ...pause }, ...write });
  }

  const lastBefore = before.contacts.at(-1);
  const lastKept = after.contacts[before.contacts.length - 1];
  if (lastBefore && lastKept?.reply && lastKept.reply !== lastBefore.reply) {
    const [row] = await rows<{ id: string }>(
      db,
      sql`select id from contacts where member_id = ${member}::uuid and kind::text <> 'other'
          order by day desc, created_at desc limit 1`,
    );
    if (row) await payload.update({ collection: "contacts", id: row.id, data: { reply: lastKept.reply }, ...write });
  }
  for (const contact of after.contacts.slice(before.contacts.length)) {
    await payload.create({
      collection: "contacts",
      data: { gym: ctx.gymId, member, by: ctx.user.id, ...contact },
      ...write,
    });
  }

  for (const task of now.tasks) {
    const old = was.tasks.find((t) => t.id === task.id);
    if (!old) {
      // A call-back is for the member's trainer. Once they have left, whoever noted it takes it on.
      const [trainer] = await rows<{ id: string }>(db, sql`select id from users where id = ${task.trainerId}::uuid and active`);
      await payload.create({
        collection: "tasks",
        data: { gym: ctx.gymId, member, text: task.text, assignee: trainer?.id ?? ctx.user.id, createdOn: task.createdOn, done: task.done },
        ...write,
      });
    } else if (task.done !== old.done) {
      await payload.update({ collection: "tasks", id: task.id, data: { done: task.done }, ...write });
    }
  }

  if (now.checkins.length > was.checkins.length) {
    await payload.create({
      collection: "attendance",
      data: { gym: ctx.gymId, member, day: ctx.today, checkedInAt: ctx.now.toISOString(), by: ctx.user.id },
      ...write,
    });
  }
}

/** Takes the gym's next receipt number. The row lock makes two desks wait for each other. */
async function nextReceipt(db: Db, gymId: string): Promise<string> {
  const [gym] = await rows<{ number: number; prefix: string }>(
    db,
    sql`update gyms set next_receipt = next_receipt + 1 where id = ${gymId}
        returning (next_receipt - 1)::int as number, receipt_prefix as prefix`,
  );
  return `${gym.prefix}-${String(gym.number).padStart(6, "0")}`;
}

interface NewPayment extends RequestMark {
  member: string;
  membership?: string;
  kind: "new" | "renewal" | "other";
  method: (typeof METHODS)[number];
  amount: number;
  note?: string;
  refundOf?: string;
}

async function addPayment(ctx: Ctx, db: Db, payment: NewPayment): Promise<{ id: string; receiptNumber: string }> {
  const receiptNumber = await nextReceipt(db, ctx.gymId);
  const created = await ctx.req.payload.create({
    collection: "payments",
    data: { gym: ctx.gymId, ...payment, receiptNumber, paidAt: ctx.now.toISOString(), receivedBy: ctx.user.id },
    req: ctx.req,
    overrideAccess: true,
  });
  return { id: created.id, receiptNumber };
}

async function planOf(ctx: Ctx, db: Db, planId: string): Promise<{ id: string; months: number; price: number }> {
  const [plan] = await rows<{ id: string; months: number; price: number }>(
    db,
    sql`select id, months::int as months, price::int as price from plans
        where id = ${planId}::uuid and gym_id = ${ctx.gymId} and coalesce(active, true)`,
  );
  if (!plan) throw new Refused(400, "Choose one of the gym's current plans.");
  return plan;
}

function moneyIn(body: Record<string, unknown>, price: number) {
  const discount = body.discount === undefined ? 0 : whole(body.discount, "Discount", 0, price);
  const paid = whole(body.paid, "Amount paid", 0, price - discount);
  const method = paid > 0 ? oneOf(body.method, "Payment method", METHODS) : undefined;
  return { discount, paid, method };
}

/** A new member: the person, their first plan term and what they paid today. Closes the lead they came from. */
export async function join(ctx: Ctx, input: unknown): Promise<{ memberId: string; receiptNumber: string | null }> {
  allow(ctx, DESK_ROLES);
  const body = record(input);
  const name = text(body.name, "Name", 80);
  const phone = rules.cleanPhone(text(body.phone, "Phone", 20));
  if (!phone) throw new Refused(400, "Enter a 10-digit mobile number.");
  const trainerId = uuid(body.trainerId, "Trainer");
  const planId = uuid(body.planId, "Plan");
  const leadId = body.leadId === undefined || body.leadId === null ? undefined : uuid(body.leadId, "Lead");
  const days = Array.isArray(body.trainingDays) ? [...new Set(body.trainingDays)] : [];
  if (days.length === 0 || !days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) {
    throw new Refused(400, "Pick at least one training day.");
  }
  const trainingDays = (days as Weekday[]).map(String) as ("0" | "1" | "2" | "3" | "4" | "5" | "6")[];
  const mark = markOf("join", body);

  return inTransaction(ctx.req, async (db) => {
    const saved = await savedBefore(db, ctx, mark);
    if (saved) return { memberId: saved.member, receiptNumber: saved.receiptNumber };
    const { payload } = ctx.req;
    const write = { req: ctx.req, overrideAccess: true } as const;
    const plan = await planOf(ctx, db, planId);
    const { discount, paid, method } = moneyIn(body, plan.price);

    // The lead they are joining from or, with "New member", the open lead who has their number.
    const [lead] = await rows<{ id: string; stage: string }>(
      db,
      sql`select id, stage::text as stage from leads
          where gym_id = ${ctx.gymId}
            and ${leadId ? sql`id = ${leadId}::uuid` : sql`phone = ${phone} and stage in ('new', 'contacted', 'trial')`}
          for update`,
    );
    if (leadId && !lead) throw new Refused(404, "No such lead in this gym.");
    if (lead?.stage === "joined") throw new Refused(409, "This lead has already joined.");
    const taken = await whoHasPhone(ctx.req, ctx.gymId, phone, lead?.id);
    if (taken) throw new Refused(409, `${taken} already has this number.`);

    const member = await payload.create({
      collection: "members",
      data: {
        gym: ctx.gymId,
        name,
        phone,
        trainer: trainerId,
        trainingDays,
        under18: flag(body.under18),
        messagesOk: flag(body.messagesOk),
        joinedOn: ctx.today,
      },
      ...write,
    });
    const term = await payload.create({
      collection: "memberships",
      data: {
        gym: ctx.gymId,
        member: member.id,
        plan: plan.id,
        kind: "new",
        price: plan.price,
        discount,
        soldOn: ctx.today,
        startsOn: ctx.today,
        endsOn: addMonths(ctx.today, plan.months),
        soldBy: ctx.user.id,
        ...mark,
      },
      ...write,
    });
    const payment = method
      ? await addPayment(ctx, db, { member: member.id, membership: term.id, kind: "new", method, amount: paid, ...mark })
      : null;
    if (lead) {
      await payload.update({
        collection: "leads",
        id: lead.id,
        data: { stage: "joined", member: member.id },
        context: { converting: true },
        ...write,
      });
    }
    await refreshMembers(db, ctx.gymId, member.id);
    return { memberId: member.id, receiptNumber: payment?.receiptNumber ?? null };
  });
}

/** Another term. It starts the day after the current one ends, or today if that has already passed. */
export async function renew(ctx: Ctx, input: unknown): Promise<{ endsOn: Day; receiptNumber: string | null }> {
  allow(ctx, DESK_ROLES);
  const body = record(input);
  const memberId = uuid(body.memberId, "Member");
  const planId = uuid(body.planId, "Plan");
  const mark = markOf("renew", body);

  return inTransaction(ctx.req, async (db) => {
    const saved = await savedBefore(db, ctx, mark);
    if (saved) return { endsOn: saved.endsOn!, receiptNumber: saved.receiptNumber };
    await lockMember(db, ctx, memberId);
    const plan = await planOf(ctx, db, planId);
    const { discount, paid, method } = moneyIn(body, plan.price);
    const until = await planEnd(db, memberId);
    const running = until >= ctx.today;
    const from = running ? until : ctx.today;
    const endsOn = addMonths(from, plan.months);

    const term = await ctx.req.payload.create({
      collection: "memberships",
      data: {
        gym: ctx.gymId,
        member: memberId,
        plan: plan.id,
        kind: "renewal",
        price: plan.price,
        discount,
        soldOn: ctx.today,
        startsOn: running ? addDays(from, 1) : ctx.today,
        endsOn,
        soldBy: ctx.user.id,
        ...mark,
      },
      req: ctx.req,
      overrideAccess: true,
    });
    const payment = method
      ? await addPayment(ctx, db, { member: memberId, membership: term.id, kind: "renewal", method, amount: paid, ...mark })
      : null;
    await refreshMembers(db, ctx.gymId, memberId);
    return { endsOn, receiptNumber: payment?.receiptNumber ?? null };
  });
}

/**
 * Money towards what a member owes, oldest unpaid term first. Part payments are fine;
 * paying more than is due is not. With `other`, a sale that is not a plan, with a note saying what.
 */
export async function takePayment(
  ctx: Ctx,
  input: unknown,
): Promise<{ paymentId: string; receiptNumber: string; dueAmount: number }> {
  allow(ctx, DESK_ROLES);
  const body = record(input);
  const memberId = uuid(body.memberId, "Member");
  const amount = whole(body.amount, "Amount", 1, MAX_RUPEES);
  const method = oneOf(body.method, "Payment method", METHODS);
  const other = flag(body.other);
  const note = other ? text(body.note, "What the payment is for", 120) : optionalText(body.note, "Note", 120);

  const mark = markOf("payment", body);

  return inTransaction(ctx.req, async (db) => {
    const reply = async (payment: string, receiptNumber: string) => {
      const [member] = await rows<{ due: number }>(db, sql`select due_amount::int as due from members where id = ${memberId}::uuid`);
      return { paymentId: payment, receiptNumber, dueAmount: member.due };
    };
    const before = await savedBefore(db, ctx, mark);
    if (before) return reply(before.payment!, before.receiptNumber!);
    await lockMember(db, ctx, memberId);
    let payment: NewPayment = { member: memberId, kind: "other", method, amount, note, ...mark };
    if (!other) {
      const [owed] = await rows<{ id: string; kind: "new" | "renewal"; due: number }>(
        db,
        sql`select t.id, t.kind::text as kind,
                   (t.price - t.discount - coalesce((select sum(p.amount) from payments p where p.membership_id = t.id), 0))::int as due
            from memberships t
            where t.member_id = ${memberId}::uuid and t.cancelled_on is null
              and t.price - t.discount - coalesce((select sum(p.amount) from payments p where p.membership_id = t.id), 0) > 0
            order by t.starts_on
            limit 1`,
      );
      if (!owed) throw new Refused(409, "Nothing is due from this member.");
      if (amount > owed.due) throw new Refused(400, `Only ${rupees(owed.due)} is due on this plan.`);
      payment = { ...payment, membership: owed.id, kind: owed.kind };
    }
    const saved = await addPayment(ctx, db, payment);
    await refreshMembers(db, ctx.gymId, memberId);
    return reply(saved.id, saved.receiptNumber);
  });
}

/** Ends the plan term a refunded payment was for. Whatever was still due on it is no longer owed. */
async function endTerm(db: Db, ctx: Ctx, memberId: string, termId: string): Promise<void> {
  const [term] = await rows<{ starts_on: Day; ends_on: Day; cancelled_on: Day | null }>(
    db,
    sql`select starts_on, ends_on, cancelled_on from memberships where id = ${termId}::uuid`,
  );
  // Another payment for it was given back before. The day it ended then stays.
  if (term.cancelled_on) return;
  if (term.ends_on < ctx.today) {
    await rows(db, sql`update memberships set cancelled_on = ${ctx.today}, updated_at = now() where id = ${termId}::uuid`);
    return;
  }

  // Ending this term would leave days without a plan before the next one.
  const after = sql`member_id = ${memberId}::uuid and cancelled_on is null and starts_on >= ${term.starts_on}`;
  const [later] = await rows<{ starts_on: Day; ends_on: Day }>(
    db,
    sql`select starts_on, ends_on from memberships t where ${after} and id <> ${termId}::uuid
          and (select sum(p.amount) from payments p where p.membership_id = t.id) > 0
        order by starts_on desc limit 1`,
  );
  if (later) {
    throw new Refused(409, `A later plan is already paid for, from ${longDay(later.starts_on)} to ${longDay(later.ends_on)}. Refund that one first.`);
  }
  // A later term nobody has paid for has no payment to refund, so it ends together with this one.
  // One that has not started keeps its first day: an end before its start would make no sense anywhere.
  await rows(
    db,
    sql`update memberships set cancelled_on = ${ctx.today}, ends_on = greatest(starts_on, ${ctx.today}), updated_at = now() where ${after}`,
  );
  if (term.starts_on <= ctx.today) {
    // A pause that was running on it ends today as well.
    await rows(
      db,
      sql`update pauses set until = ${ctx.today}, updated_at = now()
          where member_id = ${memberId}::uuid and gym_id = ${ctx.gymId} and "from" <= ${ctx.today} and until > ${ctx.today}`,
    );
  }
}

/** Gives a payment back in full. With `endPlan`, the term it paid for stops today and owes nothing more. */
export async function refund(ctx: Ctx, input: unknown): Promise<{ receiptNumber: string }> {
  allow(ctx, MONEY_ROLES);
  const body = record(input);
  const paymentId = uuid(body.paymentId, "Payment");
  const endPlan = flag(body.endPlan);
  const mark = markOf("refund", body);

  return inTransaction(ctx.req, async (db) => {
    const before = await savedBefore(db, ctx, mark);
    if (before) return { receiptNumber: before.receiptNumber! };
    const [paid] = await rows<{
      member_id: string;
      membership_id: string | null;
      kind: NewPayment["kind"];
      method: NewPayment["method"];
      amount: number;
      receipt_number: string;
    }>(
      db,
      sql`select member_id, membership_id, kind::text as kind, method::text as method, amount::int as amount, receipt_number
          from payments where id = ${paymentId}::uuid and gym_id = ${ctx.gymId} for update`,
    );
    if (!paid) throw new Refused(404, "No such payment in this gym.");
    if (paid.amount < 0) throw new Refused(409, "A refund cannot be refunded.");
    // Asked only once the payment's row is locked: a second refund arriving at the same moment
    // waits for the first, then sees it here.
    const already = await rows(db, sql`select 1 from payments where refund_of_id = ${paymentId}::uuid`);
    if (already.length > 0) throw new Refused(409, "This payment has already been refunded.");
    await lockMember(db, ctx, paid.member_id);
    if (endPlan && paid.membership_id) await endTerm(db, ctx, paid.member_id, paid.membership_id);

    const saved = await addPayment(ctx, db, {
      member: paid.member_id,
      membership: paid.membership_id ?? undefined,
      kind: paid.kind,
      method: paid.method,
      amount: -paid.amount,
      refundOf: paymentId,
      note: `Refund of ${paid.receipt_number}`,
      ...mark,
    });
    await refreshMembers(db, ctx.gymId, paid.member_id);
    return { receiptNumber: saved.receiptNumber };
  });
}

/** Stops the clock on a plan. The paused days are added to its end. */
export async function pause(ctx: Ctx, input: unknown): Promise<{ until: Day; planEndsOn: Day }> {
  allow(ctx, DESK_ROLES);
  const body = record(input);
  const memberId = uuid(body.memberId, "Member");
  const days = whole(body.days, "Days", 1, 90);
  const { planEndsOn } = await changeMember(ctx, memberId, (state, member) => {
    if (member.expiresOn < ctx.today) throw new Refused(409, "This plan has ended. Renew it first.");
    if (isPaused(member, ctx.today)) throw new Refused(409, "This plan is already paused.");
    return rules.pauseMember(state, memberId, days);
  });
  return { until: addDays(ctx.today, days - 1), planEndsOn };
}

/** Ends a pause early. The unused days come back off the plan's end. */
export async function resume(ctx: Ctx, input: unknown): Promise<{ planEndsOn: Day }> {
  allow(ctx, DESK_ROLES);
  const memberId = uuid(record(input).memberId, "Member");
  const { planEndsOn } = await changeMember(ctx, memberId, (state, member) => {
    if (!isPaused(member, ctx.today)) throw new Refused(409, "This plan is not paused.");
    return rules.resumeMember(state, memberId);
  });
  return { planEndsOn };
}

export interface CheckInResult {
  /** True when the member was already checked in today; nothing new was recorded. */
  already: boolean;
  /** True when the plan had ended before today. The visit is still recorded, and the desk is warned. */
  expired: boolean;
  /** Always 0 for a trainer, who sees no money. */
  dueAmount: number;
  /** True when this check-in ended a pause early. */
  resumed: boolean;
}

/** One check-in per member per day. Checking in ends a pause and clears a follow-up snooze. */
export async function checkIn(ctx: Ctx, input: unknown): Promise<CheckInResult> {
  const memberId = uuid(record(input).memberId, "Member");
  const { before } = await changeMember(ctx, memberId, (state) => rules.checkIn(state, memberId, indiaTime(ctx.now)));
  return {
    already: before.visits.includes(ctx.today),
    expired: before.expiresOn < ctx.today,
    dueAmount: hasRole(ctx.user, DESK_ROLES) ? before.dueAmount : 0,
    resumed: isPaused(before, ctx.today),
  };
}

/** The same rules as on the WhatsApp button, for requests that do not come from it. A call needs no consent to messages. */
function mayContact(member: Member, kind: (typeof CONTACT_KINDS)[number], channel: (typeof CHANNELS)[number]): void {
  const consent = { under18: member.under18, messagesOk: member.messagesOk || channel === "call" };
  const blocked = whatsappBlock(consent, ABSENCE_KINDS.includes(kind as ContactKind) ? "absence" : "other");
  if (blocked) throw new Refused(409, blocked);
}

/**
 * Notes that staff opened a WhatsApp chat or made a call. For a lead it also moves
 * the next follow-up two days on. Pass `taskId` to tick off the call-back task it answers.
 */
export async function logContact(ctx: Ctx, input: unknown): Promise<{ ok: true }> {
  const body = record(input);
  const kind = oneOf(body.kind, "Kind", CONTACT_KINDS);
  const channel = oneOf(body.channel, "Channel", CHANNELS);
  const step = optionalText(body.step, "Step", 10);
  const { payload } = ctx.req;
  const write = { req: ctx.req, overrideAccess: true } as const;

  if (body.leadId !== undefined && body.leadId !== null) {
    const leadId = uuid(body.leadId, "Lead");
    await inTransaction(ctx.req, async (db) => {
      const [lead] = await rows<{ stage: string }>(
        db,
        sql`select stage::text from leads where id = ${leadId}::uuid and gym_id = ${ctx.gymId} for update`,
      );
      if (!lead) throw new Refused(404, "No such lead in this gym.");
      // A lead wrote to the gym first. Once they join, what they agreed to is on the member record.
      if (lead.stage === "joined" && channel === "message") {
        throw new Refused(409, "This person has joined. Write to them from their member page.");
      }
      await payload.create({
        collection: "contacts",
        data: { gym: ctx.gymId, lead: leadId, day: ctx.today, kind: "enquiry", channel, by: ctx.user.id },
        ...write,
      });
      if (lead.stage === "joined" || lead.stage === "lost") return;
      await payload.update({
        collection: "leads",
        id: leadId,
        data: { followUpOn: addDays(ctx.today, 2), ...(lead.stage === "new" ? { stage: "contacted" } : {}) },
        ...write,
      });
    });
    return { ok: true };
  }

  if (kind === "dues") allow(ctx, DESK_ROLES);
  const memberId = uuid(body.memberId, "Member");
  const taskId = body.taskId === undefined || body.taskId === null ? undefined : uuid(body.taskId, "Task");
  if (kind === "enquiry" || kind === "other") {
    // Not part of the follow-up ladder, so it is logged without touching the rules.
    await inTransaction(ctx.req, async (db) => {
      await lockMember(db, ctx, memberId);
      mayContact((await loadGymState(db, ctx.gymId, ctx.today, memberId)).members[0], kind, channel);
      await payload.create({
        collection: "contacts",
        data: { gym: ctx.gymId, member: memberId, day: ctx.today, kind: "other", channel, by: ctx.user.id },
        ...write,
      });
    });
    return { ok: true };
  }
  await changeMember(ctx, memberId, (state, member) => {
    mayContact(member, kind, channel);
    return rules.logContact(state, memberId, { kind: kind as ContactKind, channel, ...(step ? { step } : {}) }, taskId);
  });
  return { ok: true };
}

/**
 * What the member said. Coming: off the list for three days. Pause: the plan is paused.
 * Call me: a call-back task for their trainer. No answer: off today's list. After a call they are back tomorrow,
 * after a message at the next step.
 */
export async function recordOutcome(ctx: Ctx, input: unknown): Promise<{ ok: true }> {
  const body = record(input);
  const memberId = uuid(body.memberId, "Member");
  const reply: Reply = oneOf(body.reply, "Outcome", REPLIES);
  const pauseDays = body.pauseDays === undefined ? 14 : whole(body.pauseDays, "Days", 1, 90);
  await changeMember(ctx, memberId, (state, member) => {
    if (reply === "pause") {
      if (member.expiresOn < ctx.today) throw new Refused(409, "This plan has ended. Renew it first.");
      if (isPaused(member, ctx.today)) throw new Refused(409, "This plan is already paused.");
    }
    const next = rules.recordReply(state, memberId, reply, pauseDays);
    return reply === "no-answer" ? rules.tryAgainTomorrow(next, memberId) : next;
  });
  return { ok: true };
}
