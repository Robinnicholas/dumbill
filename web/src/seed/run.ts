import { createLocalReq, type Payload, type PayloadRequest } from "payload";
import { gym as site } from "../config/gym.ts";
import { addDays } from "../lib/dates.ts";
import { indiaDay } from "../lib/india.ts";
import type { Day } from "../lib/types.ts";
import { assertDemoDatabase, inTransaction, rows, sql, type Db } from "../server/db.ts";
import { refreshMembers } from "../server/derived.ts";
import { isUnset } from "../server/settings.ts";
import { checkDemo } from "./check.ts";
import { moment } from "./clock.ts";
import { northlineHistory, OPEN_DAYS, PLANS } from "./history.ts";
import type { Plan } from "./records.ts";
import { SOUTHSIDE_PLAN, southsideHistory } from "./southside.ts";
import { writeHistory, type SeededGym } from "./write.ts";

// Made up. The site config only has a placeholder, and the address prints on every receipt.
const NORTHLINE_ADDRESS = "2nd floor, 12 Station Road, Bengaluru 560001";

// Every table that holds demo data. Payload's own tables (migrations, preferences) are left alone.
const TABLES = [
  "contacts", "tasks", "measurements", "pauses", "attendance", "payments", "memberships",
  "leads", "members_training_days", "members", "plans", "users_sessions", "users", "gyms",
];

interface StaffMember {
  key: string;
  name: string;
  email: string;
  role: "owner" | "manager" | "trainer" | "frontdesk";
  password: string;
}

function setting(name: string): string {
  const value = process.env[name];
  if (!value || isUnset(value)) throw new Error(`${name} is empty or still the placeholder from .env.example. Set it in .env first.`);
  return value;
}

/** The people who work at Northline. The config file names two trainers; a gym this size has four. */
function northlineStaff(): StaffMember[] {
  const trainers = [...site.trainers, { id: "arun", name: "Arun" }, { id: "nisha", name: "Nisha" }];
  return [
    { key: "owner", name: "Anita Rao", email: setting("DEMO_OWNER_EMAIL"), role: "owner", password: setting("DEMO_OWNER_PASSWORD") },
    { key: "manager", name: "Suresh Iyer", email: "manager@northline.test", role: "manager", password: setting("DEMO_MANAGER_PASSWORD") },
    { key: "desk", name: "Kavya", email: "desk@northline.test", role: "frontdesk", password: setting("DEMO_FRONTDESK_PASSWORD") },
    ...trainers.map((t): StaffMember => ({
      key: t.id, name: t.name, email: `${t.name.toLowerCase()}@northline.test`, role: "trainer", password: setting("DEMO_TRAINER_PASSWORD"),
    })),
  ];
}

function southsideStaff(): StaffMember[] {
  const password = setting("DEMO_OTHER_GYM_PASSWORD");
  return [
    { key: "owner", name: "Rohan Das", email: "owner@southside.test", role: "owner", password },
    { key: "isha", name: "Isha", email: "isha@southside.test", role: "trainer", password },
  ];
}

/** A gym with its staff and plans, made through Payload so that passwords are hashed. */
async function openGym(
  req: PayloadRequest,
  data: { name: string; phone?: string; address?: string; receiptPrefix: string },
  staff: StaffMember[],
  plans: Plan[],
): Promise<SeededGym> {
  const { payload } = req;
  const write = { req, overrideAccess: true } as const;
  const gym = await payload.create({ collection: "gyms", data: { ...data, nextReceipt: 1 }, ...write });
  const seeded: SeededGym = { id: gym.id, receiptPrefix: data.receiptPrefix, staff: {}, plans: {} };
  for (const { key, ...person } of staff) {
    seeded.staff[key] = (await payload.create({ collection: "users", data: { gym: gym.id, ...person }, ...write })).id;
  }
  for (const { name, months, price, key } of plans) {
    seeded.plans[key] = (await payload.create({ collection: "plans", data: { gym: gym.id, name, months, price, active: true }, ...write })).id;
  }
  return seeded;
}

/** Dates the gym, its staff and its plans to the day it was set up, not to the moment of seeding. */
async function backdate(db: Db, gymId: string, day: Day): Promise<void> {
  const at = moment(day, 600);
  await rows(db, sql`update gyms set created_at = ${at}::timestamptz, updated_at = ${at}::timestamptz where id = ${gymId}`);
  await rows(db, sql`update users set created_at = ${at}::timestamptz, updated_at = ${at}::timestamptz where gym_id = ${gymId}`);
  await rows(db, sql`update plans set created_at = ${at}::timestamptz, updated_at = ${at}::timestamptz where gym_id = ${gymId}`);
}

/**
 * Empties the demo database and fills it again: the same data every time for the same
 * `today`, with everything placed relative to it. Refuses any database but the demo ones.
 * All of it is one transaction, so a failed run leaves the previous data as it was.
 */
export async function seedDemo(payload: Payload, today: Day = indiaDay()): Promise<void> {
  const database = await assertDemoDatabase(payload);
  console.log(`Resetting ${database} for ${today}…`);
  const northline = northlineHistory(today);
  const southside = southsideHistory(today);
  const staff = { northline: northlineStaff(), southside: southsideStaff() };

  const req = await createLocalReq({}, payload);
  await inTransaction(req, async (db) => {
    await rows(db, sql.raw(`truncate table ${TABLES.map((t) => `"${t}"`).join(", ")} cascade`));

    const main = await openGym(
      req,
      { name: site.name, phone: site.phone, address: NORTHLINE_ADDRESS, receiptPrefix: "NL" },
      staff.northline,
      [PLANS.month, PLANS.quarter, PLANS.year],
    );
    await writeHistory(db, main, northline);
    await backdate(db, main.id, addDays(today, -OPEN_DAYS - 7));

    const other = await openGym(req, { name: "Southside Strength", receiptPrefix: "SS" }, staff.southside, [SOUTHSIDE_PLAN]);
    await writeHistory(db, other, southside);
    await backdate(db, other.id, addDays(today, -90));

    for (const gym of [main, other]) await refreshMembers(db, gym.id, null);
    await checkDemo(db, main.id, today);
  });
}
