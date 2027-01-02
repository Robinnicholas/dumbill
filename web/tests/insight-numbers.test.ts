// The numbers behind the insights: notVisiting, endingWorth, oldMoneyDue, renewalByTrainer and firstDayOnRecord.
// Follows "Insights" in docs/metric-definitions.md. Each number has its own gym, with one member on each side of
// every boundary. What a member's plan is worth, or what they owe, is a power of two, so a wrong total says who is
// wrongly in it or missing.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Payload } from "payload";
import { dbOf, type Db } from "../src/server/db.ts";
import { refreshMembers } from "../src/server/derived.ts";
import type { Filters } from "../src/server/filters.ts";
import * as reports from "../src/server/reports.ts";
import { createGym, PASSWORD, resetDatabase, shutdown, sql, type TestGym } from "./helpers.ts";
import { addLeadOf, addPerson, addVisit, insert, type PaperPerson, type PaperTerm } from "./paper.ts";

const TODAY = "2026-06-30";
const JUNE = { from: "2026-06-01", to: TODAY } as const;

/** Trained by Uday when it says so, and by the gym's first trainer otherwise. */
type Person = PaperPerson & { uday?: true; referral?: true };

interface Gym extends TestGym {
  uday: string;
}

/** A plan term that is worth this much after a discount of 5. */
const worth = (amount: number, starts: string, ends: string, over: Partial<PaperTerm> = {}): PaperTerm => ({
  plan: "quarter",
  price: amount + 5,
  discount: 5,
  starts,
  ends,
  ...over,
});

/** A plan term of 1000 on which this much is still owed. */
const owes = (amount: number, sold: string, over: Partial<PaperTerm> = {}): PaperTerm => ({
  plan: "quarter",
  price: 1000,
  sold,
  starts: sold,
  ends: "2026-12-31",
  paid: [[1000 - amount, "cash", `${sold} 09:00`]],
  ...over,
});

const [LONG_AGO, LATER] = ["2026-05-01", "2026-07-31"];
// The last 14 days are 17 to 30 June.
const RESTING: Record<string, Person> = {
  "came 14 days ago": { uday: true, referral: true, terms: [worth(1, LONG_AGO, LATER)], visits: ["2026-06-16 23:50"] },
  "came 13 days ago": { terms: [worth(2, LONG_AGO, LATER)], visits: ["2026-06-17 00:10"] },
  "came today": { terms: [worth(4, LONG_AGO, LATER)], visits: ["2026-05-02 07:00", "2026-06-30 07:00"] },
  "joined on the first of the 14 days": { terms: [worth(8, "2026-06-17", LATER)] },
  "joined a day after it": { terms: [worth(16, "2026-06-18", LATER)] },
  "paused until the first of the 14 days": { terms: [worth(32, LONG_AGO, LATER)], pauses: [["2026-06-10", "2026-06-17"]] },
  "back from a pause the day before": { uday: true, terms: [worth(64, LONG_AGO, LATER)], pauses: [["2026-06-10", "2026-06-16"]] },
  "paused from today": { terms: [worth(128, LONG_AGO, LATER)], pauses: [["2026-06-30", "2026-07-05"]] },
  "pauses from tomorrow": { referral: true, terms: [worth(256, LONG_AGO, LATER)], pauses: [["2026-07-01", "2026-07-05"]] },
  "ended yesterday": { terms: [worth(512, LONG_AGO, "2026-06-29")] },
  "ends today": { terms: [worth(1024, LONG_AGO, TODAY)] },
  // Only the plan that runs today counts, but the one before it shows that the member was there.
  "renewed in the 14 days": { terms: [worth(2048, LONG_AGO, "2026-06-19"), worth(4096, "2026-06-20", LATER, { plan: "month" })] },
  "came back in the 14 days": { terms: [worth(8192, LONG_AGO, "2026-06-16"), worth(8192, "2026-06-18", LATER)] },
  "two plans at once": { referral: true, terms: [worth(16_384, LONG_AGO, LATER, { plan: "month" }), worth(32_768, "2026-05-02", LATER)] },
  // A plan refunded today still covers today, but it has been paid back.
  "refunded today": { uday: true, terms: [worth(65_536, LONG_AGO, TODAY, { cancelled: TODAY })] },
  "two plans, one refunded today": { referral: true, terms: [worth(131_072, LONG_AGO, LATER, { plan: "month" }), worth(262_144, "2026-05-02", TODAY, { cancelled: TODAY })] },
  // The refunded plan does not count, but it shows that the member was there on 17 June.
  "refunded in the 14 days, then bought again": { terms: [worth(524_288, LONG_AGO, "2026-06-19", { cancelled: "2026-06-19" }), worth(1_048_576, "2026-06-20", LATER)] },
};

// 31 May is 30 days ago. What counts is the day a term was sold, not the day it starts.
const OWING: Record<string, Person> = {
  "sold 30 days ago": { terms: [owes(1, "2026-05-31", { starts: LONG_AGO })] },
  "sold 31 days ago": { uday: true, terms: [owes(2, "2026-05-30", { starts: "2026-06-15" })] },
  "sold long ago and cancelled": { terms: [owes(4, LONG_AGO, { cancelled: "2026-06-01" })] },
  "two old plans": { referral: true, terms: [owes(8, "2026-03-01"), owes(16, "2026-04-01", { plan: "month" })] },
  "an old plan and a new one": { terms: [owes(32, "2026-04-15", { plan: "month" }), owes(64, "2026-06-20")] },
  "sold today": { uday: true, terms: [owes(128, TODAY)] },
  "paid too much": { referral: true, terms: [owes(-256, LONG_AGO)] },
  "paid in full": { terms: [owes(0, LONG_AGO)] },
};

// Ending in 30 days: 30 June to 30 July.
const ENDING: Record<string, Person> = {
  "ends today": { terms: [worth(1, LONG_AGO, TODAY, { plan: "month" })] },
  "ends in 30 days": { uday: true, terms: [worth(2, LONG_AGO, "2026-07-30")] },
  "ends in 31 days": { referral: true, terms: [worth(4, LONG_AGO, "2026-07-31")] },
  "ended yesterday": { terms: [worth(8, LONG_AGO, "2026-06-29")] },
  "already renewed past it": { terms: [worth(16, LONG_AGO, "2026-07-10"), worth(32, "2026-07-11", "2026-10-10")] },
  "renewed, and that ends too": { referral: true, terms: [worth(64, "2026-06-01", "2026-07-05", { plan: "month" }), worth(128, "2026-07-06", "2026-07-25")] },
  "two that end together": { uday: true, terms: [worth(512, "2026-06-20", "2026-07-15", { plan: "month" }), worth(256, "2026-06-01", "2026-07-15")] },
  // A plan that was refunded ends that day. Its member is counted, but the money has already gone back.
  "refunded today": { uday: true, terms: [worth(1024, LONG_AGO, TODAY, { cancelled: TODAY })] },
  "renewed, and that refunded today": { referral: true, terms: [worth(2048, LONG_AGO, "2026-06-19"), worth(4096, "2026-06-20", TODAY, { plan: "month", cancelled: TODAY })] },
  // Here the latest plan is not the refunded one, so it counts in full.
  "refunded, then bought again": { terms: [worth(8192, LONG_AGO, "2026-06-09", { cancelled: "2026-06-09" }), worth(16_384, "2026-06-10", "2026-07-20")] },
  "renewed early, and that refunded today": { terms: [worth(32_768, LONG_AGO, "2026-07-05", { plan: "month" }), worth(65_536, "2026-07-06", TODAY, { cancelled: TODAY })] },
};

const month = (starts: string, ends: string, over: Partial<PaperTerm> = {}): PaperTerm => ({ plan: "month", price: 1500, starts, ends, ...over });
const LEAVING: Record<string, Person> = {
  "first day, renewed": { terms: [month("2026-05-02", "2026-06-01"), month("2026-06-02", "2026-08-01")] },
  "not renewed": { referral: true, terms: [month("2026-05-11", "2026-06-10")] },
  cancelled: { terms: [month("2026-05-20", "2026-06-12", { cancelled: "2026-06-12" })] },
  "ended today": { terms: [month("2026-03-31", TODAY, { plan: "quarter" })] },
  "ends tomorrow": { terms: [month("2026-06-02", "2026-07-01")] },
  "Uday's, renewed": { uday: true, terms: [month("2026-05-16", "2026-06-15"), month("2026-06-25", "2026-07-24")] },
  "Uday's, gone in May": { uday: true, terms: [month("2026-05-01", "2026-05-31")] },
  "Uday's, renewed with another plan": { uday: true, referral: true, terms: [month("2026-03-21", "2026-06-20", { plan: "quarter" }), month("2026-06-21", "2026-07-20")] },
};

let db: Db;
let resting: Gym;
let owing: Gym;
let ending: Gym;
let leaving: Gym;
let empty: Gym;

async function fill(payload: Payload, slug: string, people: Record<string, Person>): Promise<Gym> {
  const gym = await createGym(payload, slug);
  const second = await payload.create({
    collection: "users",
    data: { name: `${slug} Uday`, email: `uday@${slug}.test`, password: PASSWORD, role: "trainer", gym: gym.id },
    overrideAccess: true,
  });
  for (const [name, { uday, referral, ...person }] of Object.entries(people)) {
    const member = await addPerson(gym, uday ? second.id : gym.users.trainer.id, name, person);
    if (!referral) continue;
    // The second lead would count everybody here twice, if leads were joined.
    await addLeadOf(gym, member, { source: "website", enquired: "2026-01-01", closed: "2026-03-02" });
    await addLeadOf(gym, member, { source: "referral", enquired: "2026-01-02", closed: "2026-03-01" });
  }
  await refreshMembers(db, gym.id, null);
  return { ...gym, uday: second.id };
}

before(async () => {
  const payload = await resetDatabase();
  db = await dbOf({ payload, transactionID: undefined });
  resting = await fill(payload, "resting", RESTING);
  owing = await fill(payload, "owing", OWING);
  ending = await fill(payload, "ending", ENDING);
  leaving = await fill(payload, "leaving", LEAVING);
  empty = await fill(payload, "nobody", {});
});

after(shutdown);

type Choice = Partial<Pick<Filters, "plan" | "trainer" | "source" | "method">>;
const filters = (choice: Choice = {}, period: { from: string; to: string } = JUNE): Filters => ({ ...period, range: "custom", ...choice });

describe("paying but not coming", () => {
  const notVisiting = async (chosen: Filters) => {
    const { days, memberIds, worth: total } = await reports.notVisiting(db, resting.id, chosen, TODAY);
    assert.equal(days, 14);
    return [memberIds.length, total];
  };

  it("counts who was there on 17 June, has a plan today, and has neither come nor paused since", async () => {
    // 1 + 8 + 64 + 256 + 1024 + 4096 + (16384 + 32768 of one member) + 131072 + 1048576
    assert.deepEqual(await notVisiting(filters()), [9, 1_234_249]);
  });

  it("follows the plan that runs today, not the one before it", async () => {
    assert.deepEqual(await notVisiting(filters({ plan: resting.plans.month })), [3, 151_552]); // 4096 + 16384 + 131072
    assert.deepEqual(await notVisiting(filters({ plan: resting.plans.quarter })), [7, 1_082_697]); // 1 + 8 + 64 + 256 + 1024 + 32768 + 1048576
  });

  it("leaves out a plan refunded today, and its member with it unless another plan runs", async () => {
    // Uday trains three who have not come. Two have an untouched plan (1 + 64), the third was refunded today.
    assert.deepEqual(await notVisiting(filters({ trainer: resting.uday })), [2, 65]);
    // One member was refunded one of two plans: here with the plan that is left, then with the refunded one.
    assert.deepEqual(await notVisiting(filters({ source: "referral", plan: resting.plans.month })), [2, 147_456]); // 16384 + 131072
    assert.deepEqual(await notVisiting(filters({ source: "referral", plan: resting.plans.quarter })), [3, 33_025]); // 1 + 256 + 32768
  });

  it("follows the trainer and the lead source, alone and together", async () => {
    assert.deepEqual(await notVisiting(filters({ trainer: resting.uday })), [2, 65]); // 1 + 64
    assert.deepEqual(await notVisiting(filters({ source: "referral" })), [4, 180_481]); // 1 + 256 + 16384 + 32768 + 131072
    assert.deepEqual(await notVisiting(filters({ source: "referral", trainer: resting.uday })), [1, 1]);
    assert.deepEqual(await notVisiting(filters({ source: "website" })), [0, 0], "the lead that closed second decides nothing");
  });

  it("is as of today, whatever the period and the payment method", async () => {
    assert.deepEqual(await notVisiting(filters({ method: "card" }, { from: "2026-01-01", to: "2026-01-31" })), [9, 1_234_249]);
  });
});

describe("what the plans ending in 30 days are worth", () => {
  const CASES: { name: string; choice: () => Choice; expected: [members: number, worth: number] }[] = [
    // 1 + 2 + 128 + 512 + 16384 + 32768, and two members whose latest plan was refunded today
    { name: "no filter: the latest plan only, the later start when two end together, and nothing for a refunded one", choice: () => ({}), expected: [8, 49_795] },
    { name: "1 month, by the member's current plan", choice: () => ({ plan: ending.plans.month }), expected: [4, 33_281] }, // 1 + 512 + 0 + 32768
    { name: "3 months", choice: () => ({ plan: ending.plans.quarter }), expected: [4, 16_514] }, // 2 + 128 + 0 + 16384
    { name: "Uday", choice: () => ({ trainer: ending.uday }), expected: [3, 514] }, // 2 + 512 + 0
    { name: "referral", choice: () => ({ source: "referral" }), expected: [2, 128] }, // 128 + 0
    { name: "Uday and 1 month", choice: () => ({ trainer: ending.uday, plan: ending.plans.month }), expected: [1, 512] },
    { name: "referral and 1 month: only a plan refunded today", choice: () => ({ source: "referral", plan: ending.plans.month }), expected: [1, 0] },
    { name: "website, which no member's first lead has", choice: () => ({ source: "website" }), expected: [0, 0] },
    { name: "cash, which changes nothing", choice: () => ({ method: "cash" }), expected: [8, 49_795] },
  ];
  for (const { name, choice, expected } of CASES) {
    it(name, async () => {
      const found = await reports.endingWorth(db, ending.id, filters(choice()), TODAY);
      assert.deepEqual([found.members, found.worth], expected);
      const { endingIn30 } = await reports.peopleNumbers(db, ending.id, filters(choice()), TODAY);
      assert.equal(found.members, endingIn30, "the same members as the tile");
    });
  }
});

describe("old money due", () => {
  const CASES: { name: string; choice: () => Choice; old: [amount: number, members: number]; all: [amount: number, members: number] }[] = [
    // Old: 2; 8 + 16; 32. All: also 1, 64 and 128. What one member paid too much takes nothing off.
    { name: "no filter: sold 31 days ago is old, 30 days ago is not", choice: () => ({}), old: [58, 3], all: [251, 5] },
    { name: "1 month", choice: () => ({ plan: owing.plans.month }), old: [48, 2], all: [48, 2] }, // 16 + 32
    { name: "3 months", choice: () => ({ plan: owing.plans.quarter }), old: [10, 2], all: [203, 5] }, // 2 + 8; 1 + 2 + 8 + 64 + 128
    { name: "Uday", choice: () => ({ trainer: owing.uday }), old: [2, 1], all: [130, 2] }, // 2; 2 + 128
    { name: "referral", choice: () => ({ source: "referral" }), old: [24, 1], all: [24, 1] },
    { name: "referral and 1 month", choice: () => ({ source: "referral", plan: owing.plans.month }), old: [16, 1], all: [16, 1] },
    { name: "website, which no member's first lead has", choice: () => ({ source: "website" }), old: [0, 0], all: [0, 0] },
    { name: "cash, which changes nothing", choice: () => ({ method: "cash" }), old: [58, 3], all: [251, 5] },
  ];
  for (const { name, choice, old, all } of CASES) {
    it(name, async () => {
      const found = await reports.oldMoneyDue(db, owing.id, filters(choice()), TODAY);
      const { moneyDue } = await reports.moneyNumbers(db, owing.id, filters(choice()));
      assert.deepEqual([found.amount, found.members], old);
      assert.deepEqual([moneyDue.amount, moneyDue.members], all);
      assert.ok(found.amount <= moneyDue.amount && found.members <= moneyDue.members);
    });
  }
});

const rowsOf = (list: Awaited<ReturnType<typeof reports.renewalByTrainer>>) => Object.fromEntries(list.map((row) => [row.trainerId, [row.trainer, row.ended, row.renewed]]));
const tile = async (chosen: Filters) => (await reports.peopleNumbers(db, leaving.id, chosen, TODAY)).renewal.current;

/** While the test runs, the member "not renewed" has this trainer. */
async function withTrainer(trainer: string, test: () => Promise<void>): Promise<void> {
  const move = (id: string) => sql("update members set trainer_id = $1 where gym_id = $2 and name = 'not renewed'", [id, leaving.id]);
  await move(trainer);
  try {
    await test();
  } finally {
    await move(leaving.users.trainer.id);
  }
}

describe("renewal by trainer", () => {
  const byTrainer = async (chosen: Filters) => {
    const list = await reports.renewalByTrainer(db, leaving.id, chosen, TODAY);
    const total = (key: "ended" | "renewed") => list.reduce((sum, row) => sum + row[key], 0);
    assert.deepEqual({ ended: total("ended"), renewed: total("renewed") }, await tile(chosen), "the rows add up to the tile");
    return rowsOf(list);
  };

  it("gives each trainer's members their own two counts", async () => {
    assert.deepEqual(await byTrainer(filters()), {
      // Renewed; not renewed; ended today. Not the cancelled one, nor the one that ends tomorrow.
      [leaving.users.trainer.id]: ["leaving trainer", 3, 1],
      [leaving.uday]: ["leaving Uday", 2, 2],
    });
  });

  it("follows the plan that ended and the lead source", async () => {
    assert.deepEqual(await byTrainer(filters({ plan: leaving.plans.quarter })), {
      [leaving.users.trainer.id]: ["leaving trainer", 1, 0],
      [leaving.uday]: ["leaving Uday", 1, 1],
    });
    assert.deepEqual(await byTrainer(filters({ source: "referral" })), {
      [leaving.users.trainer.id]: ["leaving trainer", 1, 0],
      [leaving.uday]: ["leaving Uday", 1, 1],
    });
    assert.deepEqual(await byTrainer(filters({ source: "website" })), {});
  });

  it("follows the period, but never counts a plan that has not ended yet", async () => {
    assert.deepEqual(await byTrainer(filters({}, { from: "2026-05-31", to: "2026-05-31" })), { [leaving.uday]: ["leaving Uday", 1, 0] });
    assert.deepEqual(await byTrainer(filters({}, { from: TODAY, to: "2026-07-31" })), { [leaving.users.trainer.id]: ["leaving trainer", 1, 0] });
  });

  it("leaves one row when a trainer is chosen, alone and with the other filters", async () => {
    const [first, uday] = [leaving.users.trainer.id, leaving.uday];
    const { month: oneMonth, quarter } = leaving.plans;
    assert.deepEqual(await byTrainer(filters({ trainer: first })), { [first]: ["leaving trainer", 3, 1] });
    assert.deepEqual(await byTrainer(filters({ trainer: uday })), { [uday]: ["leaving Uday", 2, 2] });
    assert.deepEqual(await byTrainer(filters({ trainer: first, plan: oneMonth })), { [first]: ["leaving trainer", 2, 1] });
    assert.deepEqual(await byTrainer(filters({ trainer: uday, source: "referral" })), { [uday]: ["leaving Uday", 1, 1] });
    assert.deepEqual(await byTrainer(filters({ trainer: uday, source: "referral", plan: quarter })), { [uday]: ["leaving Uday", 1, 1] });
    assert.deepEqual(await byTrainer(filters({ trainer: uday, source: "referral", plan: oneMonth })), {});
    assert.deepEqual(await byTrainer(filters({ trainer: uday }, { from: "2026-05-31", to: "2026-05-31" })), { [uday]: ["leaving Uday", 1, 0] });
  });

  it("has a row for anyone on this gym's staff who trains members, whatever their role", async () => {
    const manager = leaving.users.manager.id;
    await withTrainer(manager, async () => {
      assert.deepEqual(await byTrainer(filters()), {
        [manager]: ["leaving manager", 1, 0],
        [leaving.users.trainer.id]: ["leaving trainer", 2, 1],
        [leaving.uday]: ["leaving Uday", 2, 2],
      });
    });
  });
});

describe("the first day on record", () => {
  it("is the start of each gym's own first plan", async () => {
    const first = (gym: Gym) => reports.firstDayOnRecord(db, gym.id);
    assert.deepEqual([await first(resting), await first(owing), await first(ending), await first(leaving)], [
      "2026-05-01",
      "2026-03-01",
      "2026-05-01",
      "2026-03-21",
    ]);
  });

  it("is nothing for a gym that has sold no plan", async () => {
    assert.equal(await reports.firstDayOnRecord(db, empty.id), null);
  });
});

describe("another gym's records", () => {
  /** Every new number of a gym. */
  const everything = async (gym: Gym, chosen: Filters) => [
    await reports.revenueBySource(db, gym.id, chosen),
    await reports.notVisiting(db, gym.id, chosen, TODAY),
    await reports.endingWorth(db, gym.id, chosen, TODAY),
    await reports.oldMoneyDue(db, gym.id, chosen, TODAY),
    await reports.renewalByTrainer(db, gym.id, chosen, TODAY),
  ];
  const NOTHING = [[], { days: 14, memberIds: [], worth: 0 }, { members: 0, worth: 0 }, { amount: 0, members: 0 }, []];

  it("are never in a gym that has none of its own", async () => {
    assert.deepEqual(await everything(empty, filters()), NOTHING);
  });

  it("cannot be reached by naming their plan or their trainer", async () => {
    for (const other of [resting, owing, ending, leaving]) {
      assert.deepEqual(await everything(empty, filters({ plan: other.plans.quarter })), NOTHING);
      assert.deepEqual(await everything(empty, filters({ trainer: other.uday })), NOTHING);
    }
    assert.deepEqual(await everything(leaving, filters({ plan: resting.plans.quarter })), NOTHING);
    assert.deepEqual(await everything(leaving, filters({ trainer: resting.uday })), NOTHING);
  });

  it("change nothing when they name this gym's members", async () => {
    const idOf = async (gym: Gym, name: string) => (await sql<{ id: string }>("select id from members where gym_id = $1 and name = $2", [gym.id, name]))[0].id;
    const termOf = async (member: string) => (await sql<{ id: string }>("select id from memberships where member_id = $1", [member]))[0].id;
    const before = [await everything(resting, filters()), await everything(owing, filters()), await everything(ending, filters()), await everything(leaving, filters())];

    const sleeper = await idOf(resting, "came 14 days ago");
    const term = (member_id: string, starts_on: string, ends_on: string) =>
      insert("memberships", { gym_id: empty.id, member_id, plan_id: empty.plans.month, kind: "renewal", price: 77_777, discount: 0, sold_on: "2026-01-01", starts_on, ends_on });
    const debtor = await idOf(owing, "sold 31 days ago");
    const made: [table: string, id: string][] = [
      ["attendance", await addVisit(empty, sleeper, "2026-06-20 07:00")],
      ["pauses", await insert("pauses", { gym_id: empty.id, member_id: await idOf(resting, "ends today"), from: "2026-06-20", until: "2026-06-21" })],
      ["memberships", await term(await idOf(resting, "joined a day after it"), LONG_AGO, LATER)],
      ["memberships", await term(await idOf(ending, "ends today"), "2026-07-01", "2026-07-20")],
      ["memberships", await term(await idOf(leaving, "not renewed"), "2026-06-11", "2026-07-10")],
      [
        "payments",
        await insert("payments", {
          gym_id: empty.id,
          member_id: debtor,
          membership_id: await termOf(debtor),
          kind: "new",
          method: "cash",
          amount: 2,
          paid_at: "2026-06-20T09:00:00+05:30",
          receipt_number: "X-1",
        }),
      ],
    ];
    try {
      const after = [await everything(resting, filters()), await everything(owing, filters()), await everything(ending, filters()), await everything(leaving, filters())];
      assert.deepEqual(after, before);
      assert.deepEqual(await everything(empty, filters()), NOTHING, "nor is there anything for the gym that holds them");
    } finally {
      for (const [table, id] of made.reverse()) await sql(`delete from ${table} where id = $1`, [id]);
    }
  });

  it("give no row and no name to their trainer, even if a member here has that trainer", async () => {
    await withTrainer(resting.uday, async () => {
      assert.deepEqual(rowsOf(await reports.renewalByTrainer(db, leaving.id, filters(), TODAY)), {
        [leaving.users.trainer.id]: ["leaving trainer", 2, 1], // without the member that moved
        [leaving.uday]: ["leaving Uday", 2, 2],
      });
      assert.deepEqual(await reports.renewalByTrainer(db, leaving.id, filters({ trainer: resting.uday }), TODAY), []);
      // The member is still one of this gym's, so the renewal rate itself counts the plan that ended.
      assert.deepEqual(await tile(filters()), { ended: 5, renewed: 3 });
    });
  });

  it("do not lend a member their lead source", async () => {
    const [member] = await sql<{ id: string }>("select id from members where gym_id = $1 and name = 'ends today'", [ending.id]);
    const ids = [
      await addLeadOf(empty, member.id, { source: "instagram", enquired: "2020-01-01", closed: "2020-01-02" }),
      await addLeadOf(empty, member.id, { source: "referral", enquired: "2020-01-01", closed: "2020-01-03" }),
    ];
    try {
      const worthOf = async (source: Filters["source"]) => (await reports.endingWorth(db, ending.id, filters({ source }), TODAY)).worth;
      assert.deepEqual([await worthOf("instagram"), await worthOf("referral"), await worthOf(undefined)], [0, 128, 49_795]);
    } finally {
      await sql("delete from leads where id = any($1)", [ids]);
    }
  });
});
