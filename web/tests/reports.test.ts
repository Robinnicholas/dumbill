// The dashboard's numbers, against a gym small enough to add up on paper.
// Every expected value is written out by hand from the tables below, with the sum beside it,
// and follows docs/metric-definitions.md. None of it is worked out by a query.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { addDays } from "../src/lib/dates.ts";
import { dbOf, type Db } from "../src/server/db.ts";
import { refreshMembers } from "../src/server/derived.ts";
import { parseFilters, type Filters } from "../src/server/filters.ts";
import * as reports from "../src/server/reports.ts";
import { createGym, getTestPayload, PASSWORD, resetDatabase, shutdown, sql, type TestGym } from "./helpers.ts";
import { newPhone } from "./fixtures.ts";
import { addPerson, addVisit, insert, type Paid, type PaperPerson } from "./paper.ts";

const TODAY = "2026-06-30";
/** 30 days, compared with 2 to 31 May. 1 June 2026 is a Monday. */
const JUNE = { from: "2026-06-01", to: TODAY } as const;

/** A member's trainer, plan terms and other sales. Times are India time. */
type Person = PaperPerson & { trainer: "tara" | "uday" };

const PEOPLE: Record<string, Person> = {
  // Paid just after midnight on the first day of May's period and of June's: still the day before in UTC.
  Asha: {
    trainer: "tara",
    terms: [
      { plan: "month", kind: "new", price: 1500, starts: "2026-05-01", ends: "2026-05-31", paid: [[1500, "cash", "2026-05-02 00:10"]] },
      { plan: "quarter", kind: "renewal", price: 4000, starts: "2026-06-01", ends: "2026-08-31", paid: [[4000, "upi", "2026-06-01 00:10"]] },
    ],
    // Ten minutes before May's period begins.
    others: [[50, "cash", "2026-05-01 23:50"]],
  },
  Bala: {
    trainer: "tara",
    terms: [{ plan: "month", kind: "new", price: 1500, discount: 100, starts: "2026-05-10", ends: "2026-06-10", paid: [[1400, "upi", "2026-05-10 09:00"]] }],
  },
  // Owes 200 on the first plan and 400 on the second.
  Chitra: {
    trainer: "uday",
    terms: [
      { plan: "month", kind: "new", price: 1500, starts: "2026-05-20", ends: "2026-06-20", paid: [[1300, "card", "2026-05-20 18:00"]] },
      { plan: "month", kind: "renewal", price: 1500, discount: 200, starts: "2026-06-21", ends: "2026-07-20", paid: [[900, "cash", "2026-06-21 18:00"]] },
    ],
  },
  Dev: {
    trainer: "uday",
    terms: [{ plan: "quarter", kind: "new", price: 4000, starts: "2026-06-15", ends: "2026-09-15", paid: [[4000, "bank", "2026-06-15 12:00"]] }],
    // Ten minutes after June ends. In UTC it is still 30 June.
    others: [[200, "upi", "2026-07-01 00:10"]],
  },
  // Owes 500. The plan ends 8 days from today, one day too late for "ending in 7 days".
  Esha: {
    trainer: "tara",
    terms: [{ plan: "month", kind: "new", price: 1500, starts: "2026-06-08", ends: "2026-07-08", paid: [[1000, "cash", "2026-06-08 08:00"]] }],
  },
  // Ends exactly 7 days from today. Paid ten minutes before June ends.
  Farid: {
    trainer: "uday",
    terms: [{ plan: "month", kind: "new", price: 1500, starts: "2026-06-07", ends: "2026-07-07", paid: [[1500, "upi", "2026-06-30 23:50"]] }],
  },
  // Joined, then had everything refunded and the plan ended. Owes nothing.
  Gita: {
    trainer: "tara",
    terms: [
      {
        plan: "quarter",
        kind: "new",
        price: 4000,
        starts: "2026-06-12",
        ends: "2026-06-14",
        cancelled: "2026-06-14",
        paid: [
          [4000, "card", "2026-06-12 10:00"],
          [-4000, "card", "2026-06-14 10:00"],
        ],
      },
    ],
  },
  // Lapsed in May and came back 16 days later.
  Hari: {
    trainer: "uday",
    terms: [
      { plan: "month", kind: "new", price: 1500, starts: "2026-04-25", ends: "2026-05-25", paid: [[1500, "cash", "2026-04-25 10:00"]] },
      { plan: "month", kind: "renewal", price: 1500, discount: 50, starts: "2026-06-10", ends: "2026-07-10", paid: [[1450, "upi", "2026-06-10 10:00"]] },
    ],
  },
  // Gone since 1 June, and still owes 1,000.
  Indu: {
    trainer: "tara",
    terms: [{ plan: "quarter", kind: "new", price: 4000, starts: "2026-03-01", ends: "2026-06-01", paid: [[3000, "upi", "2026-03-01 00:10"]] }],
  },
  // Paid 100 too much, which must not lower what the others owe. Ends exactly 30 days from today.
  Jatin: {
    trainer: "uday",
    terms: [{ plan: "month", kind: "new", price: 1500, discount: 600, starts: "2026-06-30", ends: "2026-07-30", paid: [[1000, "cash", "2026-06-30 11:00"]] }],
  },
  // Sold to 28 June; a pause on 10 and 11 June moved the end to today. Paid ten minutes before June.
  Kavya: {
    trainer: "tara",
    terms: [{ plan: "month", kind: "new", price: 1500, discount: 250, starts: "2026-05-28", ends: "2026-06-30", paid: [[1250, "upi", "2026-05-31 23:50"]] }],
  },
  // Left in March. Bought a locker in June.
  Lalit: {
    trainer: "uday",
    terms: [{ plan: "month", kind: "new", price: 1500, starts: "2026-02-01", ends: "2026-03-01", paid: [[1500, "upi", "2026-02-01 00:10"]] }],
    others: [[300, "cash", "2026-06-18 17:00"]],
  },
};

/** [source, stage, enquired, contacted, trial, the member it became and the day it closed] */
type LeadRow = [source: string, stage: string, enquired: string, contacted: string | null, trial: string | null, became?: [member: string, closed: string]];

// So the members' lead sources are: Chitra google, Farid phone, Dev, Esha and Hari walk-in. The other seven have none.
const LEADS: LeadRow[] = [
  ["google", "joined", "2026-05-01", "2026-05-01", null, ["Chitra", "2026-05-20"]], // the day before May's period
  ["referral", "contacted", "2026-05-02", "2026-05-02", null],
  ["walk-in", "lost", "2026-05-15", "2026-05-15", null],
  ["phone", "joined", "2026-05-31", "2026-06-01", null, ["Farid", "2026-06-07"]], // joined in June, but counted where the enquiry was
  ["website", "new", "2026-06-01", null, null],
  ["walk-in", "joined", "2026-06-02", "2026-06-03", "2026-06-04", ["Esha", "2026-06-08"]],
  ["walk-in", "joined", "2026-06-05", "2026-06-05", null, ["Dev", "2026-06-15"]],
  ["website", "contacted", "2026-06-10", "2026-06-11", null],
  ["instagram", "trial", "2026-06-12", "2026-06-12", "2026-06-20"],
  ["instagram", "lost", "2026-06-15", "2026-06-16", null],
  ["website", "lost", "2026-06-30", "2026-06-30", "2026-06-30"],
  ["google", "new", "2026-07-01", null, null], // the day after June
  // Hari has two. The walk-in closed first, although the other one enquired first.
  ["website", "joined", "2026-04-01", "2026-04-01", null, ["Hari", "2026-06-10"]],
  ["walk-in", "joined", "2026-04-20", "2026-04-20", null, ["Hari", "2026-04-25"]],
];

const VISITS: [member: string, at: string][] = [
  ["Bala", "2026-05-05 06:30"],
  ["Asha", "2026-06-01 06:05"],
  ["Kavya", "2026-06-07 00:15"], // a Sunday in India, still Saturday evening in UTC
  ["Asha", "2026-06-08 06:40"],
  ["Esha", "2026-06-10 18:30"],
  ["Farid", "2026-06-10 18:05"],
  ["Dev", "2026-06-15 06:10"],
  ["Jatin", "2026-06-30 23:50"],
  ["Hari", "2026-07-01 00:05"],
];

let db: Db;
let alpha: TestGym;
let bravo: TestGym;
let uday: string;

async function addLead(gym: TestGym, [source, stage, enquired_on, contacted_on, trial_on, became]: LeadRow, ids: Record<string, string>): Promise<void> {
  const [member, closed_on] = became ?? [];
  const member_id = member && ids[member];
  await insert("leads", { gym_id: gym.id, name: "Lead", phone: newPhone(), source, stage, enquired_on, contacted_on, trial_on, member_id, closed_on });
}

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

  const ids: Record<string, string> = {};
  for (const [name, person] of Object.entries(PEOPLE)) {
    ids[name] = await addPerson(alpha, person.trainer === "tara" ? alpha.users.trainer.id : uday, name, person);
  }
  await insert("pauses", { gym_id: alpha.id, member_id: ids.Kavya, from: "2026-06-10", until: "2026-06-11" });
  for (const lead of LEADS) await addLead(alpha, lead, ids);
  for (const [name, at] of VISITS) await addVisit(alpha, ids[name], at);

  // The second gym: one member, one lead and one visit in the same days, with numbers that stand out.
  const zoya = await addPerson(bravo, bravo.users.trainer.id, "Zoya", {
    terms: [{ plan: "quarter", kind: "new", price: 90_000, starts: "2026-05-15", ends: "2026-07-03", paid: [[77_700, "upi", "2026-06-10 12:00"]] }],
  });
  await addLead(bravo, ["google", "joined", "2026-06-09", "2026-06-09", "2026-06-10"], ids);
  // Its leads name two of the first gym's members, and closed before any of the first gym's. They decide nothing there.
  await addLead(bravo, ["walk-in", "joined", "2026-01-01", null, null, ["Kavya", "2026-01-02"]], ids);
  await addLead(bravo, ["google", "joined", "2026-01-01", null, null, ["Esha", "2026-01-02"]], ids);
  await addVisit(bravo, zoya, "2026-06-10 18:30");

  for (const gym of [alpha, bravo]) await refreshMembers(db, gym.id, null);
});

after(shutdown);

type Choice = Partial<Pick<Filters, "plan" | "trainer" | "source" | "method">>;
const filters = (period: { from: string; to: string }, choice: Choice = {}): Filters => ({ ...period, range: "custom", ...choice });

/** Everything the dashboard shows. Steps of a chart with nothing in them are left out here and checked on their own. */
async function dashboard(gymId: string, chosen: Filters) {
  const [money, people, revenue, byPlan, byMethod, byLeadSource, funnel, bySource, flow, hours] = [
    await reports.moneyNumbers(db, gymId, chosen),
    await reports.peopleNumbers(db, gymId, chosen, TODAY),
    await reports.revenueOverTime(db, gymId, chosen),
    await reports.revenueByPlan(db, gymId, chosen),
    await reports.revenueByMethod(db, gymId, chosen),
    await reports.revenueBySource(db, gymId, chosen),
    await reports.leadFunnel(db, gymId, chosen),
    await reports.leadsBySource(db, gymId, chosen),
    await reports.joinedAndLapsed(db, gymId, chosen, TODAY),
    await reports.busyHours(db, gymId, chosen),
  ];
  return {
    money,
    people,
    revenue: Object.fromEntries(revenue.points.filter((p) => p.new || p.renewal || p.other).map((p) => [p.start, [p.new, p.renewal, p.other]])),
    byPlan: byPlan.map(({ plan, amount }) => [plan, amount]),
    byMethod: byMethod.map(({ method, amount }) => [method, amount]),
    byLeadSource: byLeadSource.map(({ source, amount, members }) => [source ?? "not recorded", amount, members]).sort(),
    funnel,
    bySource: bySource.map(({ source, leads, joined }) => [source, leads, joined]),
    flow: Object.fromEntries(flow.points.filter((p) => p.joined || p.lapsed).map((p) => [p.start, [p.joined, p.lapsed]])),
    hours: hours.map(({ weekday, hour, visits }) => [weekday, hour, visits]),
  };
}
type Dashboard = Awaited<ReturnType<typeof dashboard>>;

const NO_FILTER: Dashboard = {
  money: {
    // June: 4000 Asha + 900 Chitra + 4000 Dev + 1000 Esha + 1500 Farid + 4000 - 4000 Gita + 1450 Hari + 1000 Jatin + 300 Lalit.
    // May:  1500 Asha + 1400 Bala + 1300 Chitra + 1250 Kavya.
    revenue: { current: 14_150, previous: 5_450 },
    payments: { current: 10, previous: 4 },
    // 200 + 400 Chitra, 500 Esha, 1000 Indu. Not Gita, whose plan was cancelled. Jatin's 100 too much takes nothing off.
    moneyDue: { amount: 2_100, members: 3 },
  },
  people: {
    // 30 June: Asha, Chitra, Dev, Esha, Farid, Hari, Jatin, Kavya. 31 May: Asha, Bala, Chitra, Indu, Kavya.
    activeMembers: { current: 8, previous: 5 },
    // June: Farid, Esha, Gita, Dev, Jatin. May: Bala, Chitra, Kavya (Asha began on 1 May, the day before).
    newMembers: { current: 5, previous: 3 },
    leads: { current: 7, previous: 3 },
    conversion: { current: { leads: 7, joined: 2 }, previous: { leads: 3, joined: 1 } },
    // June: Indu, Bala, Chitra (renewed), Kavya; not Gita, cancelled. May: Hari and Asha, both renewed.
    renewal: { current: { ended: 4, renewed: 1 }, previous: { ended: 2, renewed: 2 } },
    // Kavya today and Farid on 7 July; then Esha, Hari, Chitra and Jatin up to 30 July.
    endingIn7: 2,
    endingIn30: 6,
  },
  // [new, renewal, other]
  revenue: {
    "2026-06-01": [0, 4000, 0],
    "2026-06-08": [1000, 0, 0],
    "2026-06-10": [0, 1450, 0],
    "2026-06-12": [4000, 0, 0],
    "2026-06-14": [-4000, 0, 0],
    "2026-06-15": [4000, 0, 0],
    "2026-06-18": [0, 0, 300],
    "2026-06-21": [0, 900, 0],
    "2026-06-30": [2500, 0, 0], // 1000 Jatin + 1500 Farid
  },
  byPlan: [
    ["3 months", 8_000], // 4000 Asha + 4000 Dev, and Gita's 4000 given back
    ["1 month", 5_850], // 900 Chitra + 1000 Esha + 1500 Farid + 1450 Hari + 1000 Jatin
    ["Other sales", 300],
  ],
  byMethod: [
    ["upi", 6_950], // 4000 Asha + 1450 Hari + 1500 Farid
    ["bank", 4_000],
    ["cash", 3_200], // 1000 Esha + 300 Lalit + 900 Chitra + 1000 Jatin
    ["card", 0], // Gita's, taken and given back
  ],
  // [the member's lead source, amount, members who paid], in the order of the alphabet
  byLeadSource: [
    ["google", 900, 1], // Chitra
    ["not recorded", 5_300, 4], // 4000 Asha + 4000 - 4000 Gita + 1000 Jatin + 300 Lalit
    ["phone", 1_500, 1], // Farid
    ["walk-in", 6_450, 3], // 4000 Dev + 1000 Esha + 1450 Hari
  ],
  funnel: { enquired: 7, contacted: 6, trial: 3, joined: 2, lost: 2 },
  bySource: [
    ["website", 3, 0],
    ["walk-in", 2, 2],
    ["instagram", 2, 0],
  ],
  // [joined, lapsed]
  flow: {
    "2026-06-01": [0, 1], // Indu
    "2026-06-07": [1, 0], // Farid
    "2026-06-08": [1, 0], // Esha
    "2026-06-10": [0, 1], // Bala
    "2026-06-12": [1, 0], // Gita
    "2026-06-14": [0, 1], // Gita again, on the day the plan was cut short
    "2026-06-15": [1, 0], // Dev
    "2026-06-30": [1, 0], // Jatin. Kavya's last day is today, so that plan has not lapsed yet.
  },
  // [weekday, hour, visits], Sunday is 0
  hours: [
    [0, 0, 1], // Kavya
    [1, 6, 3], // Asha twice, Dev
    [2, 23, 1], // Jatin
    [3, 18, 2], // Esha, Farid
  ],
};

// Each row says only what the filter changes. Everything else must stay as it is without one.
const CASES: { name: string; choice: () => Choice; expected: Dashboard }[] = [
  { name: "no filter", choice: () => ({}), expected: NO_FILTER },
  {
    name: "plan: 1 month",
    choice: () => ({ plan: alpha.plans.month }),
    expected: {
      ...NO_FILTER,
      // Money due: 600 Chitra + 500 Esha.
      money: { revenue: { current: 5_850, previous: 5_450 }, payments: { current: 5, previous: 4 }, moneyDue: { amount: 1_100, members: 2 } },
      people: {
        ...NO_FILTER.people,
        activeMembers: { current: 6, previous: 4 }, // all but Asha and Dev; all but Indu
        newMembers: { current: 3, previous: 3 }, // Farid, Esha, Jatin
        renewal: { current: { ended: 3, renewed: 1 }, previous: { ended: 2, renewed: 2 } },
      },
      revenue: { "2026-06-08": [1000, 0, 0], "2026-06-10": [0, 1450, 0], "2026-06-21": [0, 900, 0], "2026-06-30": [2500, 0, 0] },
      byPlan: [["1 month", 5_850]],
      byMethod: [["upi", 2_950], ["cash", 2_900]], // 1450 Hari + 1500 Farid; 1000 Esha + 900 Chitra + 1000 Jatin
      byLeadSource: [["google", 900, 1], ["not recorded", 1_000, 1], ["phone", 1_500, 1], ["walk-in", 2_450, 2]], // Chitra; Jatin; Farid; Esha, Hari
      flow: { "2026-06-07": [1, 0], "2026-06-08": [1, 0], "2026-06-10": [0, 1], "2026-06-30": [1, 0] },
      hours: [[0, 0, 1], [2, 23, 1], [3, 18, 2]],
    },
  },
  {
    name: "plan: 3 months",
    choice: () => ({ plan: alpha.plans.quarter }),
    expected: {
      ...NO_FILTER,
      money: { revenue: { current: 8_000, previous: 0 }, payments: { current: 4, previous: 0 }, moneyDue: { amount: 1_000, members: 1 } },
      people: {
        ...NO_FILTER.people,
        activeMembers: { current: 2, previous: 1 }, // Asha, Dev; Indu
        newMembers: { current: 2, previous: 0 }, // Gita, Dev
        renewal: { current: { ended: 1, renewed: 0 }, previous: { ended: 0, renewed: 0 } }, // Indu
        endingIn7: 0,
        endingIn30: 0,
      },
      revenue: { "2026-06-01": [0, 4000, 0], "2026-06-12": [4000, 0, 0], "2026-06-14": [-4000, 0, 0], "2026-06-15": [4000, 0, 0] },
      byPlan: [["3 months", 8_000]],
      byMethod: [["upi", 4_000], ["bank", 4_000], ["card", 0]],
      byLeadSource: [["not recorded", 4_000, 2], ["walk-in", 4_000, 1]], // Asha, and Gita who paid and got it back; Dev
      flow: { "2026-06-01": [0, 1], "2026-06-12": [1, 0], "2026-06-14": [0, 1], "2026-06-15": [1, 0] },
      hours: [[1, 6, 3]],
    },
  },
  {
    name: "trainer: Tara (Asha, Bala, Esha, Gita, Indu, Kavya)",
    choice: () => ({ trainer: alpha.users.trainer.id }),
    expected: {
      ...NO_FILTER,
      // June: 4000 Asha + 1000 Esha + 4000 - 4000 Gita. May: 1500 + 1400 + 1250. Due: 500 Esha + 1000 Indu.
      money: { revenue: { current: 5_000, previous: 4_150 }, payments: { current: 4, previous: 3 }, moneyDue: { amount: 1_500, members: 2 } },
      people: {
        ...NO_FILTER.people,
        activeMembers: { current: 3, previous: 4 }, // Asha, Esha, Kavya; Asha, Bala, Indu, Kavya
        newMembers: { current: 2, previous: 2 }, // Esha, Gita; Bala, Kavya
        renewal: { current: { ended: 3, renewed: 0 }, previous: { ended: 1, renewed: 1 } }, // Indu, Bala, Kavya; Asha
        endingIn7: 1, // Kavya
        endingIn30: 2, // and Esha
      },
      revenue: { "2026-06-01": [0, 4000, 0], "2026-06-08": [1000, 0, 0], "2026-06-12": [4000, 0, 0], "2026-06-14": [-4000, 0, 0] },
      byPlan: [["3 months", 4_000], ["1 month", 1_000]],
      byMethod: [["upi", 4_000], ["cash", 1_000], ["card", 0]],
      byLeadSource: [["not recorded", 4_000, 2], ["walk-in", 1_000, 1]], // Asha, Gita; Esha
      flow: { "2026-06-01": [0, 1], "2026-06-08": [1, 0], "2026-06-10": [0, 1], "2026-06-12": [1, 0], "2026-06-14": [0, 1] },
      hours: [[0, 0, 1], [1, 6, 2], [3, 18, 1]],
    },
  },
  {
    name: "payment method: UPI, which changes revenue and nothing else",
    choice: () => ({ method: "upi" }),
    expected: {
      ...NO_FILTER,
      // June: 4000 Asha + 1450 Hari + 1500 Farid. May: 1400 Bala + 1250 Kavya.
      money: { ...NO_FILTER.money, revenue: { current: 6_950, previous: 2_650 }, payments: { current: 3, previous: 2 } },
      revenue: { "2026-06-01": [0, 4000, 0], "2026-06-10": [0, 1450, 0], "2026-06-30": [1500, 0, 0] },
      byPlan: [["3 months", 4_000], ["1 month", 2_950]],
      byMethod: [["upi", 6_950]],
      byLeadSource: [["not recorded", 4_000, 1], ["phone", 1_500, 1], ["walk-in", 1_450, 1]], // Asha; Farid; Hari
    },
  },
  {
    name: "payment method: card, where the month comes to nothing",
    choice: () => ({ method: "card" }),
    expected: {
      ...NO_FILTER,
      money: { ...NO_FILTER.money, revenue: { current: 0, previous: 1_300 }, payments: { current: 2, previous: 1 } },
      revenue: { "2026-06-12": [4000, 0, 0], "2026-06-14": [-4000, 0, 0] },
      byPlan: [],
      byMethod: [["card", 0]],
      byLeadSource: [], // Gita's group comes to nothing
    },
  },
  {
    name: "lead source: walk-in (Dev, Esha, Hari)",
    choice: () => ({ source: "walk-in" }),
    expected: {
      // June: 4000 Dev + 1000 Esha + 1450 Hari. Hari's first plan was paid in April. Due: 500 Esha.
      money: { revenue: { current: 6_450, previous: 0 }, payments: { current: 3, previous: 0 }, moneyDue: { amount: 500, members: 1 } },
      people: {
        activeMembers: { current: 3, previous: 0 }, // Hari's first plan had ended by 31 May
        newMembers: { current: 2, previous: 0 }, // Esha, Dev
        leads: { current: 2, previous: 1 },
        conversion: { current: { leads: 2, joined: 2 }, previous: { leads: 1, joined: 0 } },
        renewal: { current: { ended: 0, renewed: 0 }, previous: { ended: 1, renewed: 1 } }, // Hari
        endingIn7: 0,
        endingIn30: 2, // Esha, Hari
      },
      revenue: { "2026-06-08": [1000, 0, 0], "2026-06-10": [0, 1450, 0], "2026-06-15": [4000, 0, 0] },
      byPlan: [["3 months", 4_000], ["1 month", 2_450]],
      byMethod: [["bank", 4_000], ["upi", 1_450], ["cash", 1_000]],
      byLeadSource: [["walk-in", 6_450, 3]],
      funnel: { enquired: 2, contacted: 2, trial: 1, joined: 2, lost: 0 },
      bySource: [["walk-in", 2, 2]],
      flow: { "2026-06-08": [1, 0], "2026-06-15": [1, 0] },
      hours: [[1, 6, 1], [3, 18, 1]], // Dev; Esha
    },
  },
  {
    name: "lead source: website, which only Hari's second lead has, so no member does",
    choice: () => ({ source: "website" }),
    expected: {
      money: { revenue: { current: 0, previous: 0 }, payments: { current: 0, previous: 0 }, moneyDue: { amount: 0, members: 0 } },
      people: {
        activeMembers: { current: 0, previous: 0 },
        newMembers: { current: 0, previous: 0 },
        leads: { current: 3, previous: 0 },
        conversion: { current: { leads: 3, joined: 0 }, previous: { leads: 0, joined: 0 } },
        renewal: { current: { ended: 0, renewed: 0 }, previous: { ended: 0, renewed: 0 } },
        endingIn7: 0,
        endingIn30: 0,
      },
      revenue: {},
      byPlan: [],
      byMethod: [],
      byLeadSource: [],
      funnel: { enquired: 3, contacted: 2, trial: 1, joined: 0, lost: 1 },
      bySource: [["website", 3, 0]],
      flow: {},
      hours: [],
    },
  },
  {
    name: "1 month and Tara together",
    choice: () => ({ plan: alpha.plans.month, trainer: alpha.users.trainer.id }),
    expected: {
      ...NO_FILTER,
      // June: Esha. May: 1500 Asha + 1400 Bala + 1250 Kavya. Due: Esha.
      money: { revenue: { current: 1_000, previous: 4_150 }, payments: { current: 1, previous: 3 }, moneyDue: { amount: 500, members: 1 } },
      people: {
        ...NO_FILTER.people,
        activeMembers: { current: 2, previous: 3 }, // Esha, Kavya; Asha, Bala, Kavya
        newMembers: { current: 1, previous: 2 }, // Esha; Bala, Kavya
        renewal: { current: { ended: 2, renewed: 0 }, previous: { ended: 1, renewed: 1 } }, // Bala, Kavya; Asha
        endingIn7: 1,
        endingIn30: 2,
      },
      revenue: { "2026-06-08": [1000, 0, 0] },
      byPlan: [["1 month", 1_000]],
      byMethod: [["cash", 1_000]],
      byLeadSource: [["walk-in", 1_000, 1]], // Esha
      flow: { "2026-06-08": [1, 0], "2026-06-10": [0, 1] },
      hours: [[0, 0, 1], [3, 18, 1]],
    },
  },
  {
    name: "Uday, cash and Google together (Chitra)",
    choice: () => ({ trainer: uday, method: "cash", source: "google" }),
    expected: {
      // June: 900. In May Chitra paid by card. Due: 200 + 400.
      money: { revenue: { current: 900, previous: 0 }, payments: { current: 1, previous: 0 }, moneyDue: { amount: 600, members: 1 } },
      people: {
        activeMembers: { current: 1, previous: 1 },
        newMembers: { current: 0, previous: 1 },
        leads: { current: 0, previous: 0 }, // Google's two enquired on 1 May and 1 July
        conversion: { current: { leads: 0, joined: 0 }, previous: { leads: 0, joined: 0 } },
        renewal: { current: { ended: 1, renewed: 1 }, previous: { ended: 0, renewed: 0 } },
        endingIn7: 0,
        endingIn30: 1,
      },
      revenue: { "2026-06-21": [0, 900, 0] },
      byPlan: [["1 month", 900]],
      byMethod: [["cash", 900]],
      byLeadSource: [["google", 900, 1]],
      funnel: { enquired: 0, contacted: 0, trial: 0, joined: 0, lost: 0 },
      bySource: [],
      flow: {},
      hours: [],
    },
  },
  {
    name: "all four filters: 1 month, Uday, walk-in and UPI (Hari)",
    choice: () => ({ plan: alpha.plans.month, trainer: uday, source: "walk-in", method: "upi" }),
    expected: {
      money: { revenue: { current: 1_450, previous: 0 }, payments: { current: 1, previous: 0 }, moneyDue: { amount: 0, members: 0 } },
      people: {
        activeMembers: { current: 1, previous: 0 },
        newMembers: { current: 0, previous: 0 },
        leads: { current: 2, previous: 1 },
        conversion: { current: { leads: 2, joined: 2 }, previous: { leads: 1, joined: 0 } },
        renewal: { current: { ended: 0, renewed: 0 }, previous: { ended: 1, renewed: 1 } },
        endingIn7: 0,
        endingIn30: 1,
      },
      revenue: { "2026-06-10": [0, 1450, 0] },
      byPlan: [["1 month", 1_450]],
      byMethod: [["upi", 1_450]],
      byLeadSource: [["walk-in", 1_450, 1]],
      funnel: { enquired: 2, contacted: 2, trial: 1, joined: 2, lost: 0 },
      bySource: [["walk-in", 2, 2]],
      flow: {},
      hours: [],
    },
  },
];

/** What a gym with nothing to show gives. Money due and plans ending do not follow the period, so they are left to each test. */
const NOTHING = {
  revenue: {},
  byPlan: [],
  byMethod: [],
  byLeadSource: [],
  funnel: { enquired: 0, contacted: 0, trial: 0, joined: 0, lost: 0 },
  bySource: [],
  flow: {},
  hours: [],
};
const ZERO = { current: 0, previous: 0 };
const NOBODY = {
  activeMembers: ZERO,
  newMembers: ZERO,
  leads: ZERO,
  conversion: { current: { leads: 0, joined: 0 }, previous: { leads: 0, joined: 0 } },
  renewal: { current: { ended: 0, renewed: 0 }, previous: { ended: 0, renewed: 0 } },
};

describe("June 2026 on paper", () => {
  it("runs in a database session that is not on India time, where a mistake would show", async () => {
    const [{ TimeZone }] = await sql<{ TimeZone: string }>("show timezone");
    assert.notEqual(TimeZone, "Asia/Kolkata");
  });

  for (const { name, choice, expected } of CASES) {
    it(name, async () => {
      assert.deepEqual(await dashboard(alpha.id, filters(JUNE, choice())), expected);
    });
  }

  it("a period with nothing in it: zeros, and what is true today", async () => {
    const empty = { from: "2020-01-01", to: "2020-01-30" };
    assert.deepEqual(await dashboard(alpha.id, filters(empty)), {
      ...NOTHING,
      money: { revenue: ZERO, payments: ZERO, moneyDue: { amount: 2_100, members: 3 } },
      people: { ...NOBODY, endingIn7: 2, endingIn30: 6 },
    });
  });
});

describe("the day a payment belongs to", () => {
  // Payments at 00:10 and 23:50 in India, either side of a period's first and last midnight.
  const DAYS: [day: string, revenue: number, why: string][] = [
    ["2026-05-01", 50, "Asha's towel at 23:50"],
    ["2026-05-02", 1500, "Asha at 00:10, which is 1 May in UTC"],
    ["2026-05-31", 1250, "Kavya at 23:50"],
    ["2026-06-01", 4000, "Asha at 00:10, which is 31 May in UTC"],
    ["2026-06-30", 2500, "Jatin in the morning and Farid at 23:50"],
    ["2026-07-01", 200, "Dev at 00:10, which is 30 June in UTC"],
  ];
  for (const [day, revenue, why] of DAYS) {
    it(`${day}: ${why}`, async () => {
      const chosen = filters({ from: day, to: day });
      assert.equal((await reports.moneyNumbers(db, alpha.id, chosen)).revenue.current, revenue);
      const { points } = await reports.revenueOverTime(db, alpha.id, chosen);
      assert.deepEqual(points.map((p) => [p.start, p.new + p.renewal + p.other]), [[day, revenue]]);
    });
  }

  it("a one-day period is compared with the day before it", async () => {
    const first = await reports.moneyNumbers(db, alpha.id, filters({ from: "2026-06-01", to: "2026-06-01" }));
    assert.deepEqual(first.revenue, { current: 4000, previous: 1250 });
  });

  it("the payments file writes the same day, in India time", async () => {
    const rows = await reports.paymentsForExport(db, alpha.id, filters({ from: "2026-06-01", to: "2026-06-01" }));
    assert.deepEqual(rows.map((row) => [row.member, row.paidAt]), [["Asha", "2026-06-01 00:10"]]);
  });
});

describe("the steps of the time charts", () => {
  it("by day: every day of June, the quiet ones too", async () => {
    const revenue = await reports.revenueOverTime(db, alpha.id, filters(JUNE));
    const flow = await reports.joinedAndLapsed(db, alpha.id, filters(JUNE), TODAY);
    const days = Array.from({ length: 30 }, (_, i) => `2026-06-${String(i + 1).padStart(2, "0")}`);
    assert.equal(revenue.bucket, "day");
    assert.deepEqual(revenue.points.map((p) => p.start), days);
    assert.deepEqual(flow.points.map((p) => p.start), days);
    assert.deepEqual(revenue.points[1], { start: "2026-06-02", new: 0, renewal: 0, other: 0 });
    assert.deepEqual(flow.points[1], { start: "2026-06-02", joined: 0, lapsed: 0 });
  });

  it("by week: Monday to Sunday, with the first and last cut to the period", async () => {
    // 6 May is a Wednesday and 30 June a Tuesday.
    const chosen = filters({ from: "2026-05-06", to: TODAY });
    const revenue = await reports.revenueOverTime(db, alpha.id, chosen);
    assert.equal(revenue.bucket, "week");
    assert.deepEqual(revenue.points, [
      { start: "2026-05-06", new: 1400, renewal: 0, other: 0 }, // Bala on Sunday 10 May
      { start: "2026-05-11", new: 0, renewal: 0, other: 0 },
      { start: "2026-05-18", new: 1300, renewal: 0, other: 0 }, // Chitra
      { start: "2026-05-25", new: 1250, renewal: 0, other: 0 }, // Kavya, late on Sunday 31 May
      { start: "2026-06-01", new: 0, renewal: 4000, other: 0 }, // Asha, ten minutes into Monday
      { start: "2026-06-08", new: 1000, renewal: 1450, other: 0 }, // Esha, Gita and back; Hari
      { start: "2026-06-15", new: 4000, renewal: 900, other: 300 }, // Dev; Chitra; Lalit
      { start: "2026-06-22", new: 0, renewal: 0, other: 0 },
      { start: "2026-06-29", new: 2500, renewal: 0, other: 0 }, // Jatin, Farid
    ]);
    const flow = await reports.joinedAndLapsed(db, alpha.id, chosen, TODAY);
    assert.deepEqual(flow.points, [
      { start: "2026-05-06", joined: 1, lapsed: 0 }, // Bala
      { start: "2026-05-11", joined: 0, lapsed: 0 },
      { start: "2026-05-18", joined: 1, lapsed: 0 }, // Chitra
      { start: "2026-05-25", joined: 1, lapsed: 0 }, // Kavya. Hari and Asha ended here but came back.
      { start: "2026-06-01", joined: 1, lapsed: 1 }, // Farid; Indu
      { start: "2026-06-08", joined: 2, lapsed: 2 }, // Esha, Gita; Bala, Gita
      { start: "2026-06-15", joined: 1, lapsed: 0 }, // Dev
      { start: "2026-06-22", joined: 0, lapsed: 0 },
      { start: "2026-06-29", joined: 1, lapsed: 0 }, // Jatin
    ]);
  });

  it("by month: from the middle of December", async () => {
    const chosen = filters({ from: "2025-12-15", to: TODAY });
    const revenue = await reports.revenueOverTime(db, alpha.id, chosen);
    assert.equal(revenue.bucket, "month");
    assert.deepEqual(revenue.points, [
      { start: "2025-12-15", new: 0, renewal: 0, other: 0 },
      { start: "2026-01-01", new: 0, renewal: 0, other: 0 },
      { start: "2026-02-01", new: 1500, renewal: 0, other: 0 }, // Lalit, ten minutes into February
      { start: "2026-03-01", new: 3000, renewal: 0, other: 0 }, // Indu, ten minutes into March
      { start: "2026-04-01", new: 1500, renewal: 0, other: 0 }, // Hari
      { start: "2026-05-01", new: 5450, renewal: 0, other: 50 }, // 1500 + 1400 + 1300 + 1250; the towel
      { start: "2026-06-01", new: 7500, renewal: 6350, other: 300 }, // Dev, Esha, Farid, Jatin; Asha, Chitra, Hari
    ]);
    const flow = await reports.joinedAndLapsed(db, alpha.id, chosen, TODAY);
    assert.deepEqual(flow.points.map((p) => [p.start.slice(0, 7), p.joined, p.lapsed]), [
      ["2025-12", 0, 0],
      ["2026-01", 0, 0],
      ["2026-02", 1, 0], // Lalit
      ["2026-03", 1, 1], // Indu; Lalit
      ["2026-04", 1, 0], // Hari
      ["2026-05", 4, 0], // Asha, Bala, Chitra, Kavya
      ["2026-06", 5, 3], // Farid, Esha, Gita, Dev, Jatin; Indu, Bala, Gita
    ]);
  });
});

describe("the numbers behind the insights, in June", () => {
  it("come from the same members, with no filter", async () => {
    const june = filters(JUNE);
    // The last 14 days begin on 17 June. Only Jatin came, and joined within them. 4000 Asha + 1300 Chitra (whose first
    // plan covered 17 June) + 4000 Dev + 1500 Esha + 1500 Farid + 1450 Hari + 1250 Kavya (the pause was over by then).
    const { days, memberIds, worth } = await reports.notVisiting(db, alpha.id, june, TODAY);
    assert.deepEqual([days, memberIds.length, worth], [14, 7, 15_000]);
    // 1250 Kavya + 1500 Farid + 1500 Esha + 1450 Hari + 1300 Chitra + 900 Jatin.
    assert.deepEqual(await reports.endingWorth(db, alpha.id, june, TODAY), { members: 6, worth: 7_900 });
    // Sold before 31 May: Chitra's first plan (200) and Indu's (1000).
    assert.deepEqual(await reports.oldMoneyDue(db, alpha.id, june, TODAY), { amount: 1_200, members: 2 });
    const byTrainer = await reports.renewalByTrainer(db, alpha.id, june, TODAY);
    assert.deepEqual(Object.fromEntries(byTrainer.map(({ trainer, ended, renewed }) => [trainer, [ended, renewed]])), {
      "alpha trainer": [3, 0], // Indu, Bala, Kavya
      Uday: [1, 1], // Chitra
    });
    assert.equal(await reports.firstDayOnRecord(db, alpha.id), "2026-02-01"); // Lalit
    assert.equal(await reports.firstDayOnRecord(db, bravo.id), "2026-05-15"); // Zoya
  });
});

describe("the second gym", () => {
  const BRAVO: Dashboard = {
    money: { revenue: { current: 77_700, previous: 0 }, payments: { current: 1, previous: 0 }, moneyDue: { amount: 12_300, members: 1 } },
    people: {
      activeMembers: { current: 1, previous: 1 },
      newMembers: { current: 0, previous: 1 },
      leads: { current: 1, previous: 0 },
      conversion: { current: { leads: 1, joined: 1 }, previous: { leads: 0, joined: 0 } },
      renewal: { current: { ended: 0, renewed: 0 }, previous: { ended: 0, renewed: 0 } },
      endingIn7: 1,
      endingIn30: 1,
    },
    revenue: { "2026-06-10": [77_700, 0, 0] },
    byPlan: [["3 months", 77_700]],
    byMethod: [["upi", 77_700]],
    byLeadSource: [["not recorded", 77_700, 1]],
    funnel: { enquired: 1, contacted: 1, trial: 1, joined: 1, lost: 0 },
    bySource: [["google", 1, 1]],
    flow: {},
    hours: [[3, 18, 1]],
  };

  it("has its own numbers, and none of the first gym's", async () => {
    assert.deepEqual(await dashboard(bravo.id, filters(JUNE)), BRAVO);
  });

  it("gives the first gym nothing when its plan or trainer is used as a filter", async () => {
    const plan = await dashboard(alpha.id, filters(JUNE, { plan: bravo.plans.quarter }));
    const trainer = await dashboard(alpha.id, filters(JUNE, { trainer: bravo.users.trainer.id }));
    const nobody = {
      ...NOTHING,
      money: { revenue: ZERO, payments: ZERO, moneyDue: { amount: 0, members: 0 } },
      // Leads do not follow the plan or trainer filter, so gym A still sees its own.
      people: { ...NOBODY, leads: NO_FILTER.people.leads, conversion: NO_FILTER.people.conversion, endingIn7: 0, endingIn30: 0 },
      funnel: NO_FILTER.funnel,
      bySource: NO_FILTER.bySource,
    };
    assert.deepEqual({ plan, trainer }, { plan: nobody, trainer: nobody });
  });

  it("is not in the first gym's filter choices or files", async () => {
    const choices = await reports.filterChoices(db, alpha.id);
    assert.deepEqual(choices.plans.map((p) => p.id), [alpha.plans.month, alpha.plans.quarter]);
    assert.deepEqual(choices.trainers.map((t) => t.name), ["Uday", "alpha trainer"]);
    const wide = filters({ from: "2026-01-01", to: addDays(TODAY, 30) });
    assert.equal((await reports.paymentsForExport(db, alpha.id, wide)).length, 19);
    assert.equal((await reports.leadsForExport(db, alpha.id, wide)).length, 14);
    assert.deepEqual((await reports.paymentsForExport(db, bravo.id, wide)).map((row) => row.member), ["Zoya"]);
  });
});

// The previous period of "This month" and "Last month", and of the same days picked by hand.
//
// Each row below is a moment in India just inside or just outside one of the periods. On its day the same things happen:
// one payment, two members join, one older plan has its last day, and one lead enquires. A payment is twice the one
// before it, so a total can be made of one set of payments only.

/** [when, paid, what the member whose plan ended did, what became of the lead] */
type Moment = [at: string, paid: number, ended: "renewed" | "left", lead: "joined" | "lost"];

/** For pages opened on 2 January 2027. */
const NEW_YEAR: Moment[] = [
  ["2026-10-30 23:50", 1, "renewed", "joined"],
  ["2026-10-31 00:10", 2, "left", "joined"],
  ["2026-11-01 00:10", 4, "renewed", "lost"],
  ["2026-11-30 23:50", 8, "left", "joined"],
  ["2026-12-01 00:10", 16, "left", "joined"],
  ["2026-12-02 23:50", 32, "left", "lost"],
  ["2026-12-03 00:10", 64, "renewed", "joined"],
  ["2026-12-29 23:50", 128, "left", "lost"],
  ["2026-12-30 00:10", 256, "renewed", "joined"],
  ["2026-12-31 18:00", 512, "left", "joined"],
  ["2026-12-31 23:50", 1024, "renewed", "lost"],
  ["2027-01-01 00:10", 2048, "left", "joined"],
  ["2027-01-02 12:00", 4096, "renewed", "joined"],
];

/** For pages opened on 30 and 31 March 2026, after a February of 28 days. */
const MARCH: Moment[] = [
  ["2025-12-31 23:50", 1, "renewed", "joined"],
  ["2026-01-01 00:10", 2, "renewed", "lost"],
  ["2026-01-03 23:50", 4, "left", "joined"],
  ["2026-01-04 00:10", 8, "left", "joined"],
  ["2026-01-28 23:50", 16, "renewed", "lost"],
  ["2026-01-29 00:10", 32, "left", "joined"],
  ["2026-01-30 00:10", 64, "renewed", "joined"],
  ["2026-01-31 23:50", 128, "left", "lost"],
  ["2026-02-01 00:10", 256, "renewed", "lost"],
  ["2026-02-27 23:50", 512, "left", "joined"],
  ["2026-02-28 23:50", 1024, "renewed", "joined"],
  ["2026-03-01 00:10", 2048, "left", "joined"],
  ["2026-03-30 23:50", 4096, "renewed", "lost"],
  ["2026-03-31 00:10", 8192, "left", "joined"],
];

/** Writes those moments into a gym of its own. A renewed plan follows on the day after; nothing else ends before `until`. */
async function gymWith(slug: string, moments: Moment[], until: string): Promise<TestGym> {
  const gym = await createGym(await getTestPayload(), slug);
  const add = (name: string, terms: PaperPerson["terms"]) => addPerson(gym, gym.users.trainer.id, name, { terms });
  for (const [at, paid, ended, lead] of moments) {
    const day = at.slice(0, 10);
    await add(`Joined ${at}`, [{ plan: "month", price: paid, starts: day, ends: until, paid: [[paid, "upi", at]] }]);
    await add(`Joined ${at}, with a friend`, [{ plan: "month", price: 0, starts: day, ends: until }]);
    const old: PaperPerson["terms"][number] = { plan: "quarter", price: 0, starts: "2025-06-01", ends: day };
    await add(`Ended ${at}`, ended === "left" ? [old] : [old, { plan: "month", price: 0, starts: addDays(day, 1), ends: until }]);
    await addLead(gym, ["walk-in", lead, day, day, null], {});
  }
  return gym;
}

/** The headline numbers of one period. */
interface Headline {
  revenue: number;
  payments: number;
  active: number;
  joined: number;
  /** [leads, joined] */
  leads: [number, number];
  /** [ended, renewed] */
  renewal: [number, number];
}

/** The headline numbers of a page opened on `today` with this link, and the ones they are compared with. */
async function headline(gym: TestGym, today: string, link: string): Promise<{ current: Headline; previous: Headline }> {
  const chosen = parseFilters(Object.fromEntries(new URLSearchParams(link)), today);
  const { revenue, payments } = await reports.moneyNumbers(db, gym.id, chosen);
  const people = await reports.peopleNumbers(db, gym.id, chosen, today);
  const of = (when: "current" | "previous"): Headline => {
    const conversion = people.conversion[when];
    const renewal = people.renewal[when];
    assert.equal(people.leads[when], conversion.leads);
    return {
      revenue: revenue[when],
      payments: payments[when],
      active: people.activeMembers[when],
      joined: people.newMembers[when],
      leads: [conversion.leads, conversion.joined],
      renewal: [renewal.ended, renewal.renewed],
    };
  };
  return { current: of("current"), previous: of("previous") };
}

describe("the month presets on 2 January", () => {
  const today = "2027-01-02";
  let gym: TestGym;
  before(async () => {
    gym = await gymWith("newyear", NEW_YEAR, "2027-06-30");
  });

  // Active: the two who joined at each moment so far, the old plans not over yet, and the old plans renewed before that day.
  const JANUARY: Headline = { revenue: 6_144, payments: 2, active: 32, joined: 4, leads: [2, 2], renewal: [2, 1] }; // 2048 + 4096; 26 + 1 + 5
  // 16 + 32 + 64 + 128 + 256 + 512 + 1024; 22 + 4 + 4 on the 31st.
  const DECEMBER: Headline = { revenue: 2_032, payments: 7, active: 30, joined: 14, leads: [7, 4], renewal: [7, 3] };

  it("this month: 1 and 2 January beside 1 and 2 December", async () => {
    assert.deepEqual(await headline(gym, today, "range=month"), {
      current: JANUARY,
      previous: { revenue: 48, payments: 2, active: 22, joined: 4, leads: [2, 1], renewal: [2, 0] }, // 16 + 32; 12 + 8 + 2 on the 2nd
    });
  });

  it("the same two days picked by hand: beside 30 and 31 December", async () => {
    assert.deepEqual(await headline(gym, today, "from=2027-01-01&to=2027-01-02"), {
      current: JANUARY,
      previous: { revenue: 1_792, payments: 3, active: 30, joined: 6, leads: [3, 2], renewal: [3, 2] }, // 256 + 512 + 1024
    });
  });

  it("last month: December beside 1 to 30 November", async () => {
    assert.deepEqual(await headline(gym, today, "range=last-month"), {
      current: DECEMBER,
      previous: { revenue: 12, payments: 2, active: 20, joined: 4, leads: [2, 1], renewal: [2, 1] }, // 4 + 8; 8 + 10 + 2 on the 30th
    });
  });

  it("December picked by hand: beside the 31 days from 31 October", async () => {
    assert.deepEqual(await headline(gym, today, "from=2026-12-01&to=2026-12-31"), {
      current: DECEMBER,
      previous: { revenue: 14, payments: 3, active: 20, joined: 6, leads: [3, 2], renewal: [3, 1] }, // 2 + 4 + 8
    });
  });
});

describe("the month presets at the end of March, after a shorter month", () => {
  let gym: TestGym;
  before(async () => {
    gym = await gymWith("march", MARCH, "2026-09-30");
  });

  // 2048 + 4096 + 8192; 28 + 1 + 7 on the 31st.
  const TO_31_MARCH: Headline = { revenue: 14_336, payments: 3, active: 36, joined: 6, leads: [3, 2], renewal: [3, 1] };
  const TO_30_MARCH: Headline = { revenue: 6_144, payments: 2, active: 34, joined: 4, leads: [2, 1], renewal: [2, 1] }; // 2048 + 4096; 26 + 2 + 6
  const FEBRUARY: Headline = { revenue: 1_792, payments: 3, active: 31, joined: 6, leads: [3, 2], renewal: [3, 2] }; // 256 + 512 + 1024; 22 + 4 + 5

  it("this month on the 31st: beside the whole of February", async () => {
    assert.deepEqual(await headline(gym, "2026-03-31", "range=month"), { current: TO_31_MARCH, previous: FEBRUARY });
  });

  it("this month on the 30th: beside the whole of February too", async () => {
    assert.deepEqual(await headline(gym, "2026-03-30", "range=month"), { current: TO_30_MARCH, previous: FEBRUARY });
  });

  it("1 to 31 March picked by hand: beside the 31 days from 29 January", async () => {
    assert.deepEqual(await headline(gym, "2026-03-31", "from=2026-03-01&to=2026-03-31"), {
      current: TO_31_MARCH,
      previous: { revenue: 2_016, payments: 6, active: 31, joined: 12, leads: [6, 4], renewal: [6, 3] }, // 32 + 64 + 128 + February
    });
  });

  it("1 to 30 March picked by hand: beside the 30 days from 30 January", async () => {
    assert.deepEqual(await headline(gym, "2026-03-30", "from=2026-03-01&to=2026-03-30"), {
      current: TO_30_MARCH,
      previous: { revenue: 1_984, payments: 5, active: 31, joined: 10, leads: [5, 3], renewal: [5, 3] }, // 64 + 128 + February
    });
  });

  it("last month: February beside the whole of January, which is longer", async () => {
    assert.deepEqual(await headline(gym, "2026-03-31", "range=last-month"), {
      current: FEBRUARY,
      // 2 + 4 + 8 + 16 + 32 + 64 + 128; 16 + 7 + 4 on the 31st.
      previous: { revenue: 254, payments: 7, active: 27, joined: 14, leads: [7, 4], renewal: [7, 3] },
    });
  });

  it("February picked by hand: beside the 28 days from 4 January", async () => {
    assert.deepEqual(await headline(gym, "2026-03-31", "from=2026-02-01&to=2026-02-28"), {
      current: FEBRUARY,
      previous: { revenue: 248, payments: 5, active: 27, joined: 10, leads: [5, 3], renewal: [5, 2] }, // 8 + 16 + 32 + 64 + 128
    });
  });
});

// A renewal bought on 20 June and given back on 25 June never ran. It keeps one day, 1 July, for the record.
describe("a renewal refunded before its first day", () => {
  const NEVER_RAN = { plan: "month", kind: "renewal", price: 1500, sold: "2026-06-20", starts: "2026-07-01", ends: "2026-07-01", cancelled: "2026-06-25" } as const;
  const JUNE_TERM = { plan: "month", price: 1500, starts: "2026-06-01", ends: "2026-06-30", paid: [[1500, "upi", "2026-06-01 09:00"]] as Paid[] } as const;
  const JULY_TERM = { plan: "month", kind: "renewal", price: 1500, starts: "2026-07-01", ends: "2026-07-31" } as const;
  let gym: TestGym;

  before(async () => {
    gym = await createGym(await getTestPayload(), "never-ran");
    const trainer = gym.users.trainer.id;
    await addPerson(gym, trainer, "Omar", {
      terms: [JUNE_TERM, { ...NEVER_RAN, paid: [[1500, "cash", "2026-06-20 09:00"], [-1500, "cash", "2026-06-25 09:00"]] }],
    });
    await addPerson(gym, trainer, "Nila", { terms: [JUNE_TERM, JULY_TERM] });
    // Came back the day after the one that never ran.
    await addPerson(gym, trainer, "Pia", {
      terms: [{ ...JUNE_TERM, starts: "2026-05-01", ends: "2026-05-31", paid: [] }, NEVER_RAN, { ...JULY_TERM, starts: "2026-07-02" }],
    });
    await refreshMembers(db, gym.id, null);
  });

  it("covers no day: only Nila is a member on 1 July", async () => {
    const { activeMembers } = await reports.peopleNumbers(db, gym.id, filters({ from: "2026-07-01", to: "2026-07-01" }), "2026-07-03");
    assert.equal(activeMembers.current, 1);
  });

  it("is not a renewal: one of the two plans that ended in June was renewed", async () => {
    const { renewal } = await reports.peopleNumbers(db, gym.id, filters(JUNE), "2026-07-03");
    assert.deepEqual(renewal.current, { ended: 2, renewed: 1 });
    const [byTrainer] = await reports.renewalByTrainer(db, gym.id, filters(JUNE), "2026-07-03");
    assert.deepEqual([byTrainer.ended, byTrainer.renewed], [2, 1]);
  });

  it("is not a plan that lapsed: Omar lapsed on 30 June", async () => {
    const { points } = await reports.joinedAndLapsed(db, gym.id, filters({ from: "2026-06-20", to: "2026-07-03" }), "2026-07-04");
    assert.deepEqual(points.filter((p) => p.lapsed > 0).map((p) => [p.start, p.lapsed]), [["2026-06-30", 1]]);
  });

  it("is not the plan that is ending: on 28 June that is Omar's June plan", async () => {
    assert.deepEqual(await reports.endingWorth(db, gym.id, filters(JUNE), "2026-06-28"), { members: 1, worth: 1500 });
  });

  it("does not make Pia a member 14 days ago", async () => {
    const { memberIds, worth } = await reports.notVisiting(db, gym.id, filters(JUNE), "2026-07-14");
    assert.deepEqual([memberIds.length, worth], [1, 1500]);
  });

  it("leaves its payment and its refund in revenue", async () => {
    const { revenue, payments } = await reports.moneyNumbers(db, gym.id, filters(JUNE));
    assert.deepEqual([revenue.current, payments.current], [3000, 4]);
  });
});
