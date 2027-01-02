import { rows, sql, type Db } from "../server/db.ts";
import { random } from "./random.ts";
import type { GymHistory, PaymentRecord, StaffKey } from "./records.ts";

/** The real ids behind the names used in the history. */
export interface SeededGym {
  id: string;
  receiptPrefix: string;
  staff: Record<StaffKey, string>;
  plans: Record<string, string>;
}

type Row = Record<string, unknown>;

/**
 * Inserts many rows at once. They travel as one bound JSON value, and Postgres turns each
 * key into the column of that name, with the column's own type.
 */
async function insert(db: Db, table: string, list: Row[]): Promise<void> {
  if (list.length === 0) return;
  const columns = sql.raw(Object.keys(list[0]).map((name) => `"${name}"`).join(", "));
  const name = sql.raw(`"${table}"`);
  await rows(
    db,
    sql`insert into ${name} (${columns})
        select ${columns} from json_populate_recordset(null::${name}, ${JSON.stringify(list)}::json)`,
  );
}

/** Saves one gym's history. Receipts are numbered here, in the order the money came in. */
export async function writeHistory(db: Db, gym: SeededGym, { members, leads }: GymHistory): Promise<void> {
  const gym_id = gym.id;
  const rng = random(`rows ${gym.receiptPrefix}`);
  const staff = (key: StaffKey) => idFor(gym.staff, key, "staff member");
  const plan = (key: string) => idFor(gym.plans, key, "plan");
  const stamps = (r: { createdAt: string; updatedAt: string }) => ({ created_at: r.createdAt, updated_at: r.updatedAt });
  /** Rows written once and never changed since. */
  const at = (moment: string) => ({ created_at: moment, updated_at: moment });
  const ofMembers = <T>(pick: (m: GymHistory["members"][number]) => T[]) =>
    members.flatMap((m) => pick(m).map((item) => ({ member_id: m.id, item })));

  await insert(db, "members", members.map((m) => ({
    id: m.id, gym_id, name: m.name, phone: m.phone, trainer_id: staff(m.trainer), messages_ok: m.messagesOk,
    under18: m.under18, joined_on: m.joinedOn, snoozed_until: m.snoozedUntil, due_amount: 0, ...stamps(m),
  })));
  await insert(db, "members_training_days", ofMembers((m) => m.trainingDays.map((day, i) => ({ day, i }))).map(({ member_id, item }) => ({
    id: rng.uuid(), parent_id: member_id, order: item.i + 1, value: String(item.day),
  })));

  await insert(db, "leads", leads.map((l) => ({
    id: l.id, gym_id, name: l.name, phone: l.phone, source: l.source, stage: l.stage, goal: l.goal,
    enquired_on: l.enquiredOn, follow_up_on: l.followUpOn, trial_on: l.trialOn, owner_id: l.owner && staff(l.owner),
    lost_reason: l.lostReason, note: l.note, contacted_on: l.contactedOn, closed_on: l.closedOn,
    member_id: l.member?.id ?? null, ...stamps(l),
  })));

  await insert(db, "memberships", ofMembers((m) => m.terms).map(({ member_id, item: t }) => ({
    id: t.id, gym_id, member_id, plan_id: plan(t.plan.key), kind: t.kind, price: t.plan.price, discount: t.discount,
    sold_on: t.soldOn, starts_on: t.startsOn, ends_on: t.endsOn, cancelled_on: t.cancelledOn, sold_by_id: staff(t.soldBy), ...stamps(t),
  })));

  const payments = ofMembers((m) => m.payments).sort(
    (a, b) => a.item.paidAt.localeCompare(b.item.paidAt) || a.item.id.localeCompare(b.item.id),
  );
  const receipts = new Map<PaymentRecord, string>(
    payments.map(({ item }, i) => [item, `${gym.receiptPrefix}-${String(i + 1).padStart(6, "0")}`]),
  );
  await insert(db, "payments", payments.map(({ member_id, item: p }) => ({
    id: p.id, gym_id, receipt_number: receipts.get(p), member_id, membership_id: p.term?.id ?? null, kind: p.kind,
    method: p.method, amount: p.amount, paid_at: p.paidAt, refund_of_id: p.refundOf?.id ?? null,
    note: p.refundOf ? `Refund of ${receipts.get(p.refundOf)}` : p.note, received_by_id: staff(p.receivedBy), ...at(p.paidAt),
  })));
  await rows(db, sql`update gyms set next_receipt = ${payments.length + 1} where id = ${gym_id}`);

  await insert(db, "attendance", ofMembers((m) => m.visits).map(({ member_id, item: v }) => ({
    id: v.id, gym_id, member_id, day: v.day, checked_in_at: v.at, by_id: staff(v.by), ...at(v.at),
  })));
  await insert(db, "pauses", ofMembers((m) => m.pauses).map(({ member_id, item: p }) => ({
    id: p.id, gym_id, member_id, from: p.from, until: p.until, ...stamps(p),
  })));
  await insert(db, "tasks", ofMembers((m) => m.tasks).map(({ member_id, item: t }) => ({
    id: t.id, gym_id, member_id, text: t.text, assignee_id: staff(t.assignee), created_on: t.createdOn, done: t.done, ...stamps(t),
  })));
  await insert(db, "measurements", ofMembers((m) => m.measurements).map(({ member_id, item: m }) => ({
    id: m.id, gym_id, member_id, day: m.day, weight_kg: m.weightKg, waist_cm: m.waistCm, ...at(m.at),
  })));

  const contacts = [
    ...members.flatMap((m) => m.contacts.map((c) => ({ member_id: m.id, lead_id: null, c }))),
    ...leads.flatMap((l) => l.contacts.map((c) => ({ member_id: null, lead_id: l.id, c }))),
  ];
  await insert(db, "contacts", contacts.map(({ member_id, lead_id, c }) => ({
    id: c.id, gym_id, member_id, lead_id, day: c.day, kind: c.kind, channel: c.channel, step: c.step, reply: c.reply,
    by_id: staff(c.by), ...stamps(c),
  })));
}

function idFor(ids: Record<string, string>, key: string, what: string): string {
  if (!ids[key]) throw new Error(`The demo history mentions a ${what} "${key}" that was not created.`);
  return ids[key];
}
