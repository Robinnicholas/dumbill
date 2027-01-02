// Two gyms full of data, and one valid create and update for every collection.
// Shared by the isolation, role and simultaneous-request tests.
import assert from "node:assert/strict";
import type { Payload } from "payload";
import { addDays } from "../src/lib/dates.ts";
import { indiaDay } from "../src/lib/india.ts";
import * as actions from "../src/server/actions.ts";
import { contextAs, createGym, PASSWORD, sql, type Role, type TestGym } from "./helpers.ts";

/** Every collection in src/payload.config.ts. Each slug is also its table's name. */
export const SLUGS = [
  "members",
  "leads",
  "payments",
  "memberships",
  "plans",
  "attendance",
  "contacts",
  "pauses",
  "measurements",
  "tasks",
  "users",
  "gyms",
] as const;
export type Slug = (typeof SLUGS)[number];

/** Collections whose records are edited one at a time. */
export const NO_BULK_EDIT: readonly Slug[] = ["leads"];

/** What GraphQL calls one record. The list is this with an "s". */
export const TYPE: Record<Slug, string> = {
  members: "Member",
  leads: "Lead",
  payments: "Payment",
  memberships: "Membership",
  plans: "Plan",
  attendance: "Attendance",
  contacts: "Contact",
  pauses: "Pause",
  measurements: "Measurement",
  tasks: "Task",
  users: "User",
  gyms: "Gym",
};

export const ROLES: readonly Role[] = ["owner", "manager", "frontdesk", "trainer"];

export interface Fixture {
  slug: string;
  gym: TestGym;
  /** One record of each collection. */
  ids: Record<Slug, string>;
  adult: string;
  minor: string;
  /** A member whose plan is paused today. */
  resting: string;
}

let counter = 0;
/** A phone number no other record in this file has. */
export function newPhone(): string {
  counter += 1;
  return `55${String(50_000_000 + counter)}`;
}

/** A new member of this gym who has paid `paid` towards a 1,500 rupee month. */
export async function joinOne(f: { slug: string; gym: TestGym }, name: string, over: Record<string, unknown> = {}): Promise<string> {
  const desk = await contextAs(f.gym.users.frontdesk);
  const joined = await actions.join(desk, { ...joinBody(f.gym, `${f.slug} ${name}`), ...over });
  return joined.memberId;
}

export function joinBody(gym: TestGym, name: string): Record<string, unknown> {
  return {
    name,
    phone: newPhone(),
    planId: gym.plans.month,
    trainerId: gym.users.trainer.id,
    trainingDays: [1, 3, 5],
    messagesOk: true,
    paid: 500,
    method: "cash",
  };
}

async function idIn(table: Slug, memberId: string): Promise<string> {
  const [row] = await sql<{ id: string }>(`select id from ${table} where member_id = $1 order by created_at limit 1`, [memberId]);
  assert.ok(row, `the fixture has no ${table} row`);
  return row.id;
}

/** A gym with at least one record in every collection, made through the server functions. */
export async function seedGym(payload: Payload, slug: string, extraMembers = 0): Promise<Fixture> {
  const gym = await createGym(payload, slug);
  const f = { slug, gym };
  const trainer = await contextAs(gym.users.trainer);
  const desk = await contextAs(gym.users.frontdesk);

  const adult = await joinOne(f, "adult");
  const minor = await joinOne(f, "minor", { under18: true });
  const resting = await joinOne(f, "resting");
  for (let i = 0; i < extraMembers; i += 1) await joinOne(f, `extra ${i}`);

  await actions.checkIn(desk, { memberId: adult });
  await actions.pause(desk, { memberId: resting, days: 7 });
  await actions.logContact(trainer, { memberId: adult, kind: "call", channel: "call" });
  await actions.recordOutcome(trainer, { memberId: adult, reply: "call-me" });
  const lead = await payload.create({
    collection: "leads",
    data: { gym: gym.id, name: `${slug} lead`, phone: newPhone(), source: "website", stage: "new", owner: gym.users.frontdesk.id },
    req: desk.req,
    depth: 0,
    overrideAccess: false,
  });
  const measurement = await payload.create({
    collection: "measurements",
    data: { gym: gym.id, member: adult, day: indiaDay(), weightKg: 71 },
    req: trainer.req,
    depth: 0,
    overrideAccess: false,
  });

  return {
    ...f,
    adult,
    minor,
    resting,
    ids: {
      members: adult,
      leads: lead.id,
      payments: await idIn("payments", adult),
      memberships: await idIn("memberships", adult),
      plans: gym.plans.month,
      attendance: await idIn("attendance", adult),
      contacts: await idIn("contacts", adult),
      pauses: await idIn("pauses", resting),
      measurements: measurement.id,
      tasks: await idIn("tasks", adult),
      users: gym.users.frontdesk.id,
      gyms: gym.id,
    },
  };
}

/** A complete new record, so a refusal can only come from an access rule. */
export function newRecord(slug: Slug, f: Fixture): Record<string, unknown> {
  const today = indiaDay();
  const now = new Date().toISOString();
  counter += 1;
  const name = `${f.slug} new ${counter}`;
  const member = f.adult;
  const records: Record<Slug, Record<string, unknown>> = {
    members: { name, phone: newPhone(), trainer: f.gym.users.trainer.id, trainingDays: ["1"], joinedOn: today },
    leads: { name, phone: newPhone(), source: "website", stage: "new", owner: f.gym.users.frontdesk.id },
    payments: { member, membership: f.ids.memberships, kind: "new", method: "cash", amount: 1, paidAt: now, receiptNumber: name },
    memberships: {
      member,
      plan: f.gym.plans.month,
      kind: "renewal",
      price: 1,
      discount: 0,
      soldOn: today,
      startsOn: today,
      endsOn: today,
    },
    plans: { name, months: 1, price: 100, active: true },
    attendance: { member, day: addDays(today, -counter), checkedInAt: now },
    contacts: { member, day: today, kind: "other", channel: "call" },
    pauses: { member, from: today, until: today },
    measurements: { member, day: today, weightKg: 70 },
    tasks: { member, text: name, assignee: f.gym.users.trainer.id },
    users: { name, email: `new${counter}@${f.slug}.test`, password: PASSWORD, role: "frontdesk" },
    gyms: { name, receiptPrefix: "ZZ" },
  };
  return records[slug];
}

/** The same record as GraphQL wants it. Its names cannot start with a digit, so Payload calls Monday "_1". */
export function forGraphql(slug: Slug, data: Record<string, unknown>): Record<string, unknown> {
  if (slug === "members") return { ...data, trainingDays: ["_1"] };
  return slug === "gyms" ? { ...data, nextReceipt: 1 } : data;
}

/** One field of each collection that changes harmlessly, and the column it is stored in. */
const EDITS: Record<Slug, { field: string; column: string; value: (n: number) => string | number }> = {
  members: { field: "name", column: "name", value: (n) => `edited ${n}` },
  leads: { field: "name", column: "name", value: (n) => `edited ${n}` },
  payments: { field: "note", column: "note", value: (n) => `edited ${n}` },
  memberships: { field: "discount", column: "discount", value: (n) => n },
  plans: { field: "name", column: "name", value: (n) => `edited ${n}` },
  attendance: { field: "day", column: "day", value: (n) => addDays("2020-01-01", n) },
  contacts: { field: "step", column: "step", value: (n) => `edited ${n}` },
  pauses: { field: "until", column: "until", value: (n) => addDays("2030-01-01", n) },
  measurements: { field: "weightKg", column: "weight_kg", value: (n) => 30 + (n % 200) },
  tasks: { field: "text", column: "text", value: (n) => `edited ${n}` },
  users: { field: "name", column: "name", value: (n) => `edited ${n}` },
  gyms: { field: "address", column: "address", value: (n) => `edited ${n}` },
};

/** A valid change to this collection, and a way to see whether it was saved. */
export function newEdit(slug: Slug): { data: Record<string, unknown>; savedOn: (id: string) => Promise<boolean> } {
  counter += 1;
  const { field, column, value } = EDITS[slug];
  const wanted = value(counter);
  return {
    data: { [field]: wanted },
    savedOn: async (id) => {
      const [row] = await sql<{ value: string | null }>(`select "${column}"::text as value from ${slug} where id = $1`, [id]);
      return row?.value === String(wanted);
    },
  };
}

export async function exists(slug: Slug, id: string): Promise<boolean> {
  return (await sql(`select 1 from ${slug} where id = $1`, [id])).length === 1;
}

export async function countRows(slug: Slug, gymId: string): Promise<number> {
  const [row] = await sql<{ n: number }>(`select count(*)::int as n from ${slug} where ${gymColumn(slug)} = $1`, [gymId]);
  return row.n;
}

export function gymColumn(slug: Slug): string {
  return slug === "gyms" ? "id" : "gym_id";
}

/** Every stored row of a gym, to compare before and after. */
export async function snapshot(gymId: string): Promise<Record<string, unknown[]>> {
  const all: Record<string, unknown[]> = {};
  for (const slug of SLUGS) all[slug] = await sql(`select * from ${slug} where ${gymColumn(slug)} = $1 order by id`, [gymId]);
  all.trainingDays = await sql(
    `select d.* from members_training_days d join members m on m.id = d.parent_id where m.gym_id = $1 order by d.parent_id, d."order"`,
    [gymId],
  );
  return all;
}

/** Everything that would give this gym away in a reply: ids, phone numbers, receipt numbers, and its name in names and emails. */
export async function secretsOf(f: Fixture): Promise<string[]> {
  const found = [f.slug];
  for (const slug of SLUGS) {
    const ids = await sql<{ id: string }>(`select id from ${slug} where ${gymColumn(slug)} = $1`, [f.gym.id]);
    found.push(...ids.map((row) => row.id));
  }
  const texts = await sql<{ value: string }>(
    `select phone as value from members where gym_id = $1
     union all select phone from leads where gym_id = $1
     union all select receipt_number from payments where gym_id = $1`,
    [f.gym.id],
  );
  found.push(...texts.map((row) => row.value));
  return found;
}

/** Fails if a reply holds any of these, other than what the request itself contained. */
export function assertNoLeak(secrets: readonly string[], reply: string, sent: string): void {
  const leaked = secrets.filter((secret) => reply.includes(secret) && !sent.includes(secret));
  assert.deepEqual(leaked, [], `the reply to ${sent.slice(0, 200)} gives away another gym's data: ${reply.slice(0, 400)}`);
}
