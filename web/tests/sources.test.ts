// The member's lead source: which lead decides it, and every number that is filtered or grouped by it.
// Follows "Words used below", the filter table and "Revenue by lead source" in docs/metric-definitions.md.
// The expected values are added up by hand from the table of members below.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { dbOf, type Db } from "../src/server/db.ts";
import { refreshMembers } from "../src/server/derived.ts";
import { METHODS, SOURCES, type Filters } from "../src/server/filters.ts";
import * as reports from "../src/server/reports.ts";
import { createGym, PASSWORD, resetDatabase, shutdown, type TestGym } from "./helpers.ts";
import { addLeadOf, addPerson, type PaperLead, type PaperPerson } from "./paper.ts";

const TODAY = "2026-06-30";
/** Compared with 2 to 31 May. 1 June 2026 is a Monday. */
const JUNE = { from: "2026-06-01", to: TODAY } as const;
const YEAR = { from: "2025-07-01", to: TODAY } as const;

const LOW_ID = "00000000-0000-4000-8000-000000000001";
const HIGH_ID = "ffffffff-0000-4000-8000-000000000001";

interface Person extends PaperPerson {
  trainer: "tara" | "uday";
  /** Leads of this gym. Where there are two, the one that must lose is written first and has the smaller id, unless the id decides. */
  leads?: PaperLead[];
  /** A lead of the other gym that names this member, and closed before any of this gym's. */
  foreign?: PaperLead;
}

const PEOPLE: Record<string, Person> = {
  // Referral: closed first, though the other enquired first. Two plans, a part payment (owes 500), a sale and two visits.
  Closed: {
    trainer: "tara",
    leads: [
      { id: "10000000-0000-4000-8000-000000000001", source: "website", enquired: "2026-05-01", closed: "2026-06-05" },
      { id: "10000000-0000-4000-8000-000000000002", source: "referral", enquired: "2026-05-20", closed: "2026-06-01" },
    ],
    terms: [
      { plan: "month", price: 1500, starts: "2026-05-10", ends: "2026-06-09", paid: [[1500, "cash", "2026-05-10 09:00"]] },
      { plan: "month", price: 1500, starts: "2026-06-10", ends: "2026-07-09", paid: [[1000, "upi", "2026-06-10 09:00"]] },
    ],
    others: [[40, "cash", "2026-06-12 09:00"]],
    visits: ["2026-06-15 18:30", "2026-06-16 18:30"],
  },
  // Google: a lead that never closed comes last, though it enquired first.
  Open: {
    trainer: "tara",
    leads: [
      { id: "20000000-0000-4000-8000-000000000001", source: "instagram", stage: "contacted", enquired: "2026-04-01" },
      { id: "20000000-0000-4000-8000-000000000002", source: "google", enquired: "2026-06-01", closed: "2026-06-20" },
    ],
    terms: [{ plan: "quarter", price: 4000, starts: "2026-06-20", ends: "2026-09-19", paid: [[4000, "upi", "2026-06-20 09:00"]] }],
  },
  // Walk-in: both closed on one day, and this one enquired first.
  Enquired: {
    trainer: "uday",
    leads: [
      { id: "30000000-0000-4000-8000-000000000001", source: "phone", enquired: "2026-05-15", closed: "2026-06-02" },
      { id: "30000000-0000-4000-8000-000000000002", source: "walk-in", enquired: "2026-05-10", closed: "2026-06-02" },
    ],
    terms: [{ plan: "month", price: 1500, starts: "2026-06-02", ends: "2026-07-01", paid: [[1500, "cash", "2026-06-02 09:00"]] }],
  },
  // Instagram: the same days in both, so the smaller id. The plan lapsed on 14 June; a sale after it.
  Id: {
    trainer: "tara",
    leads: [
      { id: HIGH_ID, source: "google", enquired: "2026-05-10", closed: "2026-05-15" },
      { id: LOW_ID, source: "instagram", enquired: "2026-05-10", closed: "2026-05-15" },
    ],
    terms: [{ plan: "month", price: 1500, starts: "2026-05-15", ends: "2026-06-14", paid: [[1500, "card", "2026-05-15 09:00"]] }],
    others: [[70, "card", "2026-06-20 09:00"]],
  },
  // Phone: neither closed, and this one enquired first. Owes 100.
  Neither: {
    trainer: "tara",
    leads: [
      { id: "50000000-0000-4000-8000-000000000001", source: "referral", enquired: "2026-05-05" },
      { id: "50000000-0000-4000-8000-000000000002", source: "phone", enquired: "2026-05-01" },
    ],
    terms: [{ plan: "month", price: 1500, starts: "2026-06-25", ends: "2026-07-24", paid: [[1400, "bank", "2026-06-25 09:00"]] }],
  },
  One: {
    trainer: "tara",
    leads: [{ source: "website", enquired: "2026-05-28", closed: "2026-06-01" }],
    terms: [{ plan: "quarter", price: 4000, starts: "2026-06-01", ends: "2026-08-31", paid: [[4000, "bank", "2026-06-01 00:10"]] }],
  },
  None: {
    trainer: "tara",
    terms: [{ plan: "month", price: 1500, starts: "2026-06-03", ends: "2026-07-02", paid: [[1500, "cash", "2026-06-03 09:00"]] }],
    visits: ["2026-06-17 07:15"],
  },
  // None of its own, whatever the other gym has on record.
  Foreign: {
    trainer: "uday",
    foreign: { source: "website", enquired: "2026-01-01", closed: "2026-01-02" },
    terms: [{ plan: "month", price: 1500, starts: "2026-06-04", ends: "2026-07-03", paid: [[1500, "upi", "2026-06-04 09:00"]] }],
    visits: ["2026-06-18 07:15"],
  },
  // Google, although the other gym's lead closed first. Owes 800.
  Both: {
    trainer: "uday",
    leads: [{ source: "google", enquired: "2026-05-30", closed: "2026-06-05" }],
    foreign: { source: "website", enquired: "2026-01-01", closed: "2026-01-02" },
    terms: [{ plan: "month", price: 1500, starts: "2026-06-05", ends: "2026-07-04", paid: [[700, "cash", "2026-06-05 09:00"]] }],
  },
  // Referral. In June there is only money given back.
  Refunded: {
    trainer: "tara",
    leads: [{ source: "referral", enquired: "2026-03-20", closed: "2026-04-01" }],
    terms: [
      {
        plan: "month",
        price: 1500,
        starts: "2026-04-01",
        ends: "2026-04-30",
        cancelled: "2026-04-30",
        paid: [
          [1500, "cash", "2026-04-01 09:00"],
          [-300, "cash", "2026-06-11 09:00"],
        ],
      },
    ],
  },
  // Phone. Bought something in June and took it back the next day.
  Returned: {
    trainer: "tara",
    leads: [{ source: "phone", enquired: "2025-12-20", closed: "2026-01-01" }],
    terms: [{ plan: "month", price: 1500, starts: "2026-01-01", ends: "2026-01-31", paid: [[1500, "cash", "2026-01-01 09:00"]] }],
    others: [
      [2000, "card", "2026-06-08 09:00"],
      [-2000, "card", "2026-06-09 09:00"],
    ],
  },
};

let db: Db;
let alpha: TestGym;
let bravo: TestGym;
let uday: string;

before(async () => {
  const payload = await resetDatabase();
  db = await dbOf({ payload, transactionID: undefined });
  alpha = await createGym(payload, "alpha");
  bravo = await createGym(payload, "bravo");
  const second = await payload.create({
    collection: "users",
    data: { name: "Uday", email: "uday@alpha.test", password: PASSWORD, role: "trainer", gym: alpha.id },
    overrideAccess: true,
  });
  uday = second.id;

  for (const [name, { trainer, leads = [], foreign, ...person }] of Object.entries(PEOPLE)) {
    const member = await addPerson(alpha, trainer === "tara" ? alpha.users.trainer.id : uday, name, person);
    for (const lead of leads) await addLeadOf(alpha, member, lead);
    if (foreign) await addLeadOf(bravo, member, foreign);
  }
  const zoya = await addPerson(bravo, bravo.users.trainer.id, "Zoya", {
    terms: [{ plan: "quarter", price: 90_000, starts: "2026-06-01", ends: "2026-08-31", paid: [[77_700, "upi", "2026-06-10 12:00"]] }],
  });
  await addLeadOf(bravo, zoya, { source: "walk-in", enquired: "2026-05-30", closed: "2026-06-01" });
  await addLeadOf(alpha, zoya, { source: "google", enquired: "2026-01-01", closed: "2026-01-02" });

  for (const gym of [alpha, bravo]) await refreshMembers(db, gym.id, null);
});

after(shutdown);

type Choice = Partial<Pick<Filters, "plan" | "trainer" | "source" | "method">>;
const filters = (period: { from: string; to: string }, choice: Choice = {}): Filters => ({ ...period, range: "custom", ...choice });
const sum = (amounts: number[]) => amounts.reduce((total, amount) => total + amount, 0);

/** Revenue by lead source as { source: [amount, members] }. */
async function groups(gym: TestGym, chosen: Filters): Promise<Record<string, [number, number]>> {
  const list = await reports.revenueBySource(db, gym.id, chosen);
  const found = Object.fromEntries(list.map(({ source, amount, members }) => [String(source), [amount, members]] as const));
  assert.equal(Object.keys(found).length, list.length, "a source came back twice");
  return found as Record<string, [number, number]>;
}

describe("which lead decides", () => {
  const SOURCE_OF: Record<string, string[]> = {
    "walk-in": ["Enquired"],
    website: ["One"],
    phone: ["Neither", "Returned"],
    instagram: ["Id"],
    referral: ["Closed", "Refunded"],
    google: ["Both", "Open"],
  };
  for (const source of SOURCES) {
    it(`${source}: ${SOURCE_OF[source].join(" and ")}`, async () => {
      const paid = await reports.paymentsForExport(db, alpha.id, filters(YEAR, { source }));
      assert.deepEqual([...new Set(paid.map((row) => row.member))].sort(), SOURCE_OF[source]);
    });
  }

  it("no lead of this gym: not recorded, and never guessed from another gym's lead", async () => {
    // None's 1500 and Foreign's 1500.
    assert.deepEqual((await groups(alpha, filters(YEAR))).null, [3_000, 2]);
  });
});

/** One line of numbers for June, as [this period, the one before] where the dashboard gives both. */
async function numbers(gym: TestGym, chosen: Filters) {
  const [money, people, over, byPlan, byMethod, flow, hours, files] = [
    await reports.moneyNumbers(db, gym.id, chosen),
    await reports.peopleNumbers(db, gym.id, chosen, TODAY),
    await reports.revenueOverTime(db, gym.id, chosen),
    await reports.revenueByPlan(db, gym.id, chosen),
    await reports.revenueByMethod(db, gym.id, chosen),
    await reports.joinedAndLapsed(db, gym.id, chosen, TODAY),
    await reports.busyHours(db, gym.id, chosen),
    await reports.paymentsForExport(db, gym.id, chosen),
  ];
  return {
    revenue: [money.revenue.current, money.revenue.previous],
    payments: [money.payments.current, money.payments.previous],
    due: [money.moneyDue.amount, money.moneyDue.members],
    active: [people.activeMembers.current, people.activeMembers.previous],
    joined: [people.newMembers.current, people.newMembers.previous],
    renewal: [people.renewal.current.ended, people.renewal.current.renewed],
    ending: [people.endingIn7, people.endingIn30],
    charts: [sum(over.points.map((p) => p.new + p.renewal + p.other)), sum(byPlan.map((p) => p.amount)), sum(byMethod.map((p) => p.amount))],
    flow: [sum(flow.points.map((p) => p.joined)), sum(flow.points.map((p) => p.lapsed))],
    visits: hours.map(({ weekday, hour, visits }) => [weekday, hour, visits]),
    file: [files.length, sum(files.map((row) => row.amount))],
  };
}
type Numbers = Awaited<ReturnType<typeof numbers>>;

const JUNE_BY_SOURCE: Record<(typeof SOURCES)[number], Numbers> = {
  // Closed, and Refunded's 300 back: 1000 + 40 - 300.
  referral: {
    revenue: [740, 1_500],
    payments: [3, 1],
    due: [500, 1],
    active: [1, 1],
    joined: [0, 1],
    renewal: [1, 1],
    ending: [0, 1],
    charts: [740, 740, 740],
    flow: [0, 0],
    visits: [[1, 18, 1], [2, 18, 1]],
    file: [3, 740],
  },
  // Open 4000 and Both 700.
  google: {
    revenue: [4_700, 0],
    payments: [2, 0],
    due: [800, 1],
    active: [2, 0],
    joined: [2, 0],
    renewal: [0, 0],
    ending: [1, 1], // Both, on 4 July
    charts: [4_700, 4_700, 4_700],
    flow: [2, 0],
    visits: [],
    file: [2, 4_700],
  },
  // Enquired
  "walk-in": {
    revenue: [1_500, 0],
    payments: [1, 0],
    due: [0, 0],
    active: [1, 0],
    joined: [1, 0],
    renewal: [0, 0],
    ending: [1, 1],
    charts: [1_500, 1_500, 1_500],
    flow: [1, 0],
    visits: [],
    file: [1, 1_500],
  },
  // Id: a sale in June; joined in May and lapsed in June.
  instagram: {
    revenue: [70, 1_500],
    payments: [1, 1],
    due: [0, 0],
    active: [0, 1],
    joined: [0, 1],
    renewal: [1, 0],
    ending: [0, 0],
    charts: [70, 70, 70],
    flow: [0, 1],
    visits: [],
    file: [1, 70],
  },
  // Neither 1400, and Returned 2000 - 2000.
  phone: {
    revenue: [1_400, 0],
    payments: [3, 0],
    due: [100, 1],
    active: [1, 0],
    joined: [1, 0],
    renewal: [0, 0],
    ending: [0, 1],
    charts: [1_400, 1_400, 1_400],
    flow: [1, 0],
    visits: [],
    file: [3, 1_400],
  },
  // One
  website: {
    revenue: [4_000, 0],
    payments: [1, 0],
    due: [0, 0],
    active: [1, 0],
    joined: [1, 0],
    renewal: [0, 0],
    ending: [0, 0],
    charts: [4_000, 4_000, 4_000],
    flow: [1, 0],
    visits: [],
    file: [1, 4_000],
  },
};

describe("June, by the member's lead source", () => {
  for (const source of SOURCES) {
    it(`${source}: each member's records once, and nobody else's`, async () => {
      assert.deepEqual(await numbers(alpha, filters(JUNE, { source })), JUNE_BY_SOURCE[source]);
    });
  }

  it("no source chosen: everybody, those with two leads once and those with none too", async () => {
    // The six above, and None and Foreign: 1500 each, both active, joined in June and ending within 7 days, one visit each.
    assert.deepEqual(await numbers(alpha, filters(JUNE)), {
      revenue: [15_410, 3_000], // 740 + 4700 + 1500 + 70 + 1400 + 4000 + 3000
      payments: [13, 2], // 3 + 2 + 1 + 1 + 3 + 1 + 2
      due: [1_400, 3],
      active: [8, 2],
      joined: [7, 2],
      renewal: [2, 1],
      ending: [4, 6],
      charts: [15_410, 15_410, 15_410],
      flow: [7, 1],
      visits: [[1, 18, 1], [2, 18, 1], [3, 7, 1], [4, 7, 1]],
      file: [13, 15_410],
    });
  });

  it("the six sources' active members and those with no lead are all the active members", async () => {
    const active = async (choice: Choice) => (await reports.peopleNumbers(db, alpha.id, filters(JUNE, choice), TODAY)).activeMembers.current;
    const bySource: number[] = [];
    for (const source of SOURCES) bySource.push(await active({ source }));
    assert.equal(sum(bySource) + 2, await active({})); // None and Foreign
    assert.equal(sum(bySource), 6);
  });
});

describe("revenue by lead source", () => {
  const CASES: { name: string; period?: { from: string; to: string }; choice: () => Choice; expected: Record<string, [number, number]> }[] = [
    {
      name: "June: payers counted once, the member with only a refund not at all",
      choice: () => ({}),
      expected: {
        referral: [740, 1], // Closed paid twice; Refunded only got money back
        google: [4_700, 2],
        "walk-in": [1_500, 1],
        instagram: [70, 1],
        phone: [1_400, 2], // Returned did pay, and it was given back
        website: [4_000, 1],
        null: [3_000, 2],
      },
    },
    { name: "2 to 31 May", period: { from: "2026-05-02", to: "2026-05-31" }, choice: () => ({}), expected: { referral: [1_500, 1], instagram: [1_500, 1] } },
    { name: "card: phone comes to nothing and is left out", choice: () => ({ method: "card" }), expected: { instagram: [70, 1] } },
    {
      name: "Tara and cash: a group below zero stays, or the groups would not add up",
      choice: () => ({ trainer: alpha.users.trainer.id, method: "cash" }),
      expected: { referral: [-260, 1], null: [1_500, 1] }, // 40 - 300; None
    },
    {
      name: "1 month: sales that belong to no plan drop out",
      choice: () => ({ plan: alpha.plans.month }),
      expected: { referral: [700, 1], google: [700, 1], "walk-in": [1_500, 1], phone: [1_400, 1], null: [3_000, 2] },
    },
    { name: "referral and UPI", choice: () => ({ source: "referral", method: "upi" }), expected: { referral: [1_000, 1] } },
  ];
  for (const { name, period = JUNE, choice, expected } of CASES) {
    it(name, async () => {
      assert.deepEqual(await groups(alpha, filters(period, choice())), expected);
    });
  }

  it("every combination of filters: adds up to the tile, and the file holds the same payments", async () => {
    let tried = 0;
    let groupsSeen = 0;
    for (const period of [JUNE, YEAR]) {
      for (const plan of [undefined, alpha.plans.month, alpha.plans.quarter]) {
        for (const trainer of [undefined, alpha.users.trainer.id, uday]) {
          for (const method of [undefined, ...METHODS]) {
            const all = await groups(alpha, filters(period, { plan, trainer, method }));
            for (const source of [undefined, ...SOURCES]) {
              const chosen = filters(period, { plan, trainer, method, source });
              const label = JSON.stringify(chosen);
              const { revenue, payments } = await reports.moneyNumbers(db, alpha.id, chosen);
              const split = await groups(alpha, chosen);
              assert.equal(sum(Object.values(split).map(([amount]) => amount)), revenue.current, label);
              assert.ok(Object.values(split).every(([amount]) => amount !== 0), label);
              if (source) assert.deepEqual(split, source in all ? { [source]: all[source] } : {}, label);

              const file = await reports.paymentsForExport(db, alpha.id, chosen);
              assert.equal(sum(file.map((row) => row.amount)), revenue.current, label);
              assert.equal(file.length, payments.current, label);
              assert.equal(new Set(file.map((row) => row.receiptNumber)).size, file.length, `a payment is in the file twice: ${label}`);
              tried += 1;
              groupsSeen += Object.keys(split).length;
            }
          }
        }
      }
    }
    assert.equal(tried, 2 * 3 * 3 * 5 * 7);
    assert.ok(groupsSeen > 200, `only ${groupsSeen} groups had anything in them`);
  });
});

describe("the other gym", () => {
  it("has its own member, under its own lead's source", async () => {
    assert.deepEqual(await groups(bravo, filters(JUNE)), { "walk-in": [77_700, 1] });
    const walkIn = await numbers(bravo, filters(JUNE, { source: "walk-in" }));
    assert.deepEqual(walkIn, await numbers(bravo, filters(JUNE)));
    assert.deepEqual([walkIn.revenue, walkIn.due, walkIn.active], [[77_700, 0], [12_300, 1], [1, 0]]);
  });

  it("does not take the source of a lead that the first gym has for its member", async () => {
    const google = await numbers(bravo, filters(JUNE, { source: "google" }));
    assert.deepEqual([google.revenue, google.due, google.active, google.file], [[0, 0], [0, 0], [0, 0], [0, 0]]);
  });

  it("gives the first gym nothing when its plan or trainer is used as a filter", async () => {
    assert.deepEqual(await groups(alpha, filters(YEAR, { plan: bravo.plans.quarter })), {});
    assert.deepEqual(await groups(alpha, filters(YEAR, { trainer: bravo.users.trainer.id })), {});
  });
});
