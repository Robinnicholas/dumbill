// Writes a gym's records straight into the test database from a short table, so that a test can hold
// a gym small enough to add up on paper. Shared by the tests of the dashboard's numbers.
import type { Method, Source } from "../src/server/filters.ts";
import { newPhone } from "./fixtures.ts";
import { sql, type TestGym } from "./helpers.ts";

/** Times are India time: "2026-06-01 00:10". */
export type Paid = [amount: number, method: Method, at: string];

export interface PaperTerm {
  plan: keyof TestGym["plans"];
  /** When left out: "new" for the first term and "renewal" for the others. */
  kind?: "new" | "renewal";
  price: number;
  discount?: number;
  /** The day it was sold, when that is not the day it starts. */
  sold?: string;
  starts: string;
  ends: string;
  cancelled?: string;
  paid?: Paid[];
}

export interface PaperPerson {
  terms: PaperTerm[];
  /** Payments that belong to no plan term. */
  others?: Paid[];
  visits?: string[];
  pauses?: [from: string, until: string][];
}

export interface PaperLead {
  id?: string;
  source: Source;
  stage?: "new" | "contacted" | "trial" | "joined" | "lost";
  enquired: string;
  closed?: string;
}

const inIndia = (at: string) => `${at.replace(" ", "T")}:00+05:30`;
let receipts = 0;

export async function insert(table: string, row: Record<string, unknown>): Promise<string> {
  const given = Object.entries(row).filter(([, value]) => value !== undefined);
  const names = given.map(([name]) => `"${name}"`).join(", ");
  const text = `insert into ${table} (${names}) values (${given.map((_, i) => `$${i + 1}`).join(", ")}) returning id`;
  return (await sql<{ id: string }>(text, given.map(([, value]) => value)))[0].id;
}

export function addVisit(gym: TestGym, member: string, at: string): Promise<string> {
  return insert("attendance", { gym_id: gym.id, member_id: member, day: at.slice(0, 10), checked_in_at: inIndia(at) });
}

export async function addPerson(gym: TestGym, trainerId: string, name: string, person: PaperPerson): Promise<string> {
  const joined = person.terms[0].starts;
  const member = await insert("members", { gym_id: gym.id, name, phone: newPhone(), trainer_id: trainerId, joined_on: joined });
  const pay = ([amount, method, at]: Paid, kind: string, term?: string) => {
    receipts += 1;
    return insert("payments", {
      gym_id: gym.id,
      member_id: member,
      membership_id: term,
      kind,
      method,
      amount,
      paid_at: inIndia(at),
      receipt_number: `R-${receipts}`,
    });
  };
  for (const [i, { plan, price, discount = 0, starts, sold = starts, ends, cancelled, paid = [], ...term }] of person.terms.entries()) {
    const kind = term.kind ?? (i === 0 ? "new" : "renewal");
    const id = await insert("memberships", {
      gym_id: gym.id,
      member_id: member,
      plan_id: gym.plans[plan],
      kind,
      price,
      discount,
      sold_on: sold,
      starts_on: starts,
      ends_on: ends,
      cancelled_on: cancelled,
    });
    for (const payment of paid) await pay(payment, kind, id);
  }
  for (const payment of person.others ?? []) await pay(payment, "other");
  for (const at of person.visits ?? []) await addVisit(gym, member, at);
  for (const [from, until] of person.pauses ?? []) await insert("pauses", { gym_id: gym.id, member_id: member, from, until });
  return member;
}

/** A lead of this gym that became this member. The member may belong to another gym, which the app itself never does. */
export function addLeadOf(gym: TestGym, member: string, { id, source, stage = "joined", enquired, closed }: PaperLead): Promise<string> {
  return insert("leads", {
    id,
    gym_id: gym.id,
    member_id: member,
    name: `Lead for ${member}`,
    phone: newPhone(),
    source,
    stage,
    enquired_on: enquired,
    closed_on: closed,
  });
}
