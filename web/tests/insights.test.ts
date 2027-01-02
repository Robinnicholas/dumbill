// The sentences in the dashboard's Insights panel: what each one says, when it is left out, and that
// no role gets money it may not see. The rules come from docs/metric-definitions.md, "Insights".
// No database: the numbers go in by hand.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type InsightNumbers, insightsFrom } from "../src/admin/dashboard/insights.ts";
import { dashboardLinks } from "../src/admin/dashboard/links.ts";
import type { Filters } from "../src/server/filters.ts";

const TODAY = "2027-01-30";
const FILTERS: Filters = { from: "2027-01-01", to: TODAY, range: "30d" };
const TRAINER = "7f9619ff-8b86-4d01-b42d-00cf4fc964ff";

type Role = Parameters<typeof dashboardLinks>[2];

function insights(numbers: InsightNumbers, filters: Filters = FILTERS, role: Role = "owner") {
  return insightsFrom(numbers, filters, dashboardLinks(filters, TODAY, role));
}
const texts = (numbers: InsightNumbers, filters?: Filters) => insights(numbers, filters).map(({ text }) => text);

const trainer = (name: string, renewed: number, ended: number) => ({ trainerId: name, trainer: name, ended, renewed });

/** Check-ins by hour of the day, all on a Monday. */
const onMonday = (visits: Record<number, number>): InsightNumbers["hours"] =>
  Object.entries(visits).map(([hour, n]) => ({ weekday: 1, hour: Number(hour), visits: n }));

// 200 check-ins from 6 am to 12 noon, quietest from 8 am to 11 am (10 + 20 + 10).
const MORNING = { 6: 60, 7: 50, 8: 10, 9: 20, 10: 10, 11: 50 };

const NINE = ["a", "b", "c", "d", "e", "f", "g", "h", "i"];
const EVERYTHING: InsightNumbers = {
  notVisiting: { days: 14, memberIds: NINE, worth: 97_100 },
  ending: { members: 27, worth: 1_08_500 },
  moneyDue: { amount: 46_400, members: 11 },
  oldMoneyDue: { amount: 20_500, members: 4 },
  sources: [
    { source: null, amount: 2_00_000, members: 40 },
    { source: "walk-in", amount: 64_000, members: 20 },
    { source: "referral", amount: 62_400, members: 12 },
  ],
  trainers: [trainer("Meera", 40, 49), trainer("Nisha", 18, 21)],
  hours: onMonday(MORNING),
};

describe("1. paying but not coming", () => {
  it("says how many members and what their plans are worth", () => {
    assert.deepEqual(insights({ notVisiting: { days: 14, memberIds: NINE, worth: 97_100 } }), [
      {
        scope: "today",
        text: "9 members with a plan have not checked in for 14 days. Their plans are worth ₹97,100.",
        link: dashboardLinks(FILTERS, TODAY, "owner").notVisiting(NINE),
      },
    ]);
  });
  it("is right for one member, and left out for none", () => {
    assert.deepEqual(texts({ notVisiting: { days: 14, memberIds: ["one"], worth: 1_500 } }), [
      "1 member with a plan has not checked in for 14 days. Their plan is worth ₹1,500.",
    ]);
    assert.deepEqual(texts({ notVisiting: { days: 14, memberIds: [], worth: 0 } }), []);
  });
  it("leaves the money out when it is not given", () => {
    assert.deepEqual(texts({ notVisiting: { days: 14, memberIds: NINE } }), ["9 members with a plan have not checked in for 14 days."]);
  });
});

describe("2. plans ending in the next 30 days", () => {
  it("says how many members and what the plans are worth", () => {
    assert.deepEqual(insights({ ending: { members: 27, worth: 1_08_500 } }), [
      {
        scope: "today",
        text: "27 members have plans that end in the next 30 days. Those plans are worth ₹1,08,500.",
        link: dashboardLinks(FILTERS, TODAY, "owner").endingIn(30),
      },
    ]);
  });
  it("is right for one member, and left out for none", () => {
    assert.deepEqual(texts({ ending: { members: 1, worth: 4_000 } }), [
      "1 member has a plan that ends in the next 30 days. That plan is worth ₹4,000.",
    ]);
    assert.deepEqual(texts({ ending: { members: 0, worth: 0 } }), []);
  });
});

describe("3. old money due", () => {
  const moneyDue = { amount: 46_400, members: 11 };
  it("says how much of all money due is old, and from how many members", () => {
    assert.deepEqual(insights({ moneyDue, oldMoneyDue: { amount: 20_500, members: 4 } }), [
      {
        scope: "today",
        text: "₹20,500 of the ₹46,400 due (44%) is on plans sold more than 30 days ago, from 4 members.",
        link: dashboardLinks(FILTERS, TODAY, "owner").moneyDue(),
      },
    ]);
  });
  it("is right for one member, and left out when none of it is old", () => {
    assert.deepEqual(texts({ moneyDue, oldMoneyDue: { amount: 1, members: 1 } }), [
      "₹1 of the ₹46,400 due (0%) is on plans sold more than 30 days ago, from 1 member.",
    ]);
    assert.deepEqual(texts({ moneyDue, oldMoneyDue: { amount: 0, members: 0 } }), []);
  });
  it("is left out when either number could not be loaded", () => {
    assert.deepEqual(texts({ moneyDue }), []);
    assert.deepEqual(texts({ oldMoneyDue: { amount: 20_500, members: 4 } }), []);
  });
});

describe("4. revenue for each paying member, by lead source", () => {
  it("names the highest beside the lowest, and never the members with no lead on record", () => {
    assert.deepEqual(
      insights({
        sources: [
          // ₹9,000 each, the highest of all, but it is not a source.
          { source: null, amount: 3_60_000, members: 40 },
          { source: "walk-in", amount: 64_000, members: 20 },
          { source: "google", amount: 44_000, members: 11 },
          { source: "referral", amount: 52_004, members: 10 },
          // ₹10,000 each, but only 9 members.
          { source: "website", amount: 90_000, members: 9 },
        ],
      }),
      [
        {
          scope: "revenue",
          text: "Among lead sources with 10 or more paying members in this period, revenue for each paying member is highest for Referral, ₹5,200 (₹52,004 from 10 members), and lowest for Walk-in, ₹3,200 (₹64,000 from 20 members).",
        },
      ],
    );
  });
  it("needs two sources with 10 paying members: 9 is not enough", () => {
    const walkIns = { source: "walk-in", amount: 64_000, members: 20 } as const;
    assert.equal(texts({ sources: [walkIns, { source: "referral", amount: 50_000, members: 10 }] }).length, 1);
    assert.deepEqual(texts({ sources: [walkIns, { source: "referral", amount: 50_000, members: 9 }] }), []);
    assert.deepEqual(texts({ sources: [walkIns, { source: null, amount: 50_000, members: 30 }] }), []);
  });
  it("has no highest and lowest when the amounts are the same", () => {
    assert.deepEqual(texts({ sources: [{ source: "walk-in", amount: 64_000, members: 20 }, { source: "referral", amount: 32_000, members: 10 }] }), []);
  });
});

describe("5. renewal by trainer", () => {
  it("lists the trainers with the highest rate first, each with both counts", () => {
    assert.deepEqual(insights({ trainers: [trainer("Arun", 19, 19), trainer("Meera", 40, 49), trainer("Nisha", 18, 21), trainer("Vikram", 10, 20)] }), [
      {
        scope: "members",
        text: "Plans renewed, by trainer with 20 or more ended plans: Nisha 18 of 21 (86%), Meera 40 of 49 (82%), Vikram 10 of 20 (50%).",
        link: dashboardLinks(FILTERS, TODAY, "owner").ended(),
      },
    ]);
  });
  it("orders by the rate itself, not by the rounded percentage", () => {
    // 50.0% and 50.4%: both are written 50%.
    assert.deepEqual(texts({ trainers: [trainer("Meera", 60, 120), trainer("Nisha", 61, 121)] }), [
      "Plans renewed, by trainer with 20 or more ended plans: Nisha 61 of 121 (50%), Meera 60 of 120 (50%).",
    ]);
  });
  it("needs two trainers with 20 ended plans: 19 is not enough", () => {
    assert.equal(texts({ trainers: [trainer("Meera", 40, 49), trainer("Nisha", 18, 20)] }).length, 1);
    assert.deepEqual(texts({ trainers: [trainer("Meera", 40, 49), trainer("Nisha", 18, 19)] }), []);
  });
  it("has no link for a trainer, who may not open plans sold", () => {
    const [insight] = insights({ trainers: EVERYTHING.trainers }, FILTERS, "trainer");
    assert.equal(insight.link, undefined);
  });
});

describe("6. quietest hours", () => {
  const MORNING_TEXT =
    "Between 6 am and 12 pm, the quietest three hours in a row are 8 am to 11 am, with 40 of 200 check-ins (20%), all days of the week together.";

  it("names the three hours in a row with the fewest check-ins", () => {
    assert.deepEqual(insights({ hours: onMonday(MORNING) }), [{ scope: "members", text: MORNING_TEXT }]);
  });
  it("adds the days of the week together before it compares hours", () => {
    const hours = onMonday(MORNING)!.flatMap(({ hour, visits }) => [
      { weekday: 1 as const, hour, visits: visits - 5 },
      { weekday: 6 as const, hour, visits: 5 },
    ]);
    assert.deepEqual(texts({ hours }), [MORNING_TEXT]);
  });
  it("needs 200 check-ins: 199 is not enough", () => {
    assert.deepEqual(texts({ hours: onMonday({ ...MORNING, 11: 49 }) }), []);
  });
  it("needs 6 hours in use: 5 is not enough", () => {
    assert.deepEqual(texts({ hours: onMonday({ 6: 60, 7: 50, 8: 10, 9: 20, 10: 60 }) }), []);
  });
  it("counts an hour with no check-ins between the first and the last", () => {
    // 1 pm to 4 pm holds 0 + 4 + 0, and the report leaves the two empty hours out.
    assert.deepEqual(texts({ hours: onMonday({ 11: 100, 12: 40, 14: 4, 16: 40, 17: 100 }) }), [
      "Between 11 am and 6 pm, the quietest three hours in a row are 1 pm to 4 pm, with 4 of 284 check-ins (1%), all days of the week together.",
    ]);
  });
  it("starts and ends at hours that hold 1% of the check-ins, and still counts the rest in the total", () => {
    // Of 1,000 check-ins 1% is 10. 5 am has 9 and is out. 10 pm has exactly 10 and is in.
    const hours = { 5: 9, 6: 300, 7: 200, 18: 200, 19: 281, 22: 10 };
    assert.deepEqual(texts({ hours: onMonday(hours) }), [
      "Between 6 am and 11 pm, the quietest three hours in a row are 8 am to 11 am, with 0 of 1,000 check-ins (0%), all days of the week together.",
    ]);
    // With both edges out, five hours are left.
    assert.deepEqual(texts({ hours: onMonday({ 5: 9, 6: 300, 7: 200, 8: 182, 9: 100, 10: 200, 11: 9 }) }), []);
  });
  it("never runs past the last hour in use", () => {
    // 10 am to 1 pm and 11 am to 2 pm hold less, but nobody checks in after 12 noon.
    assert.deepEqual(texts({ hours: onMonday({ 6: 100, 7: 50, 8: 40, 9: 40, 10: 40, 11: 10 }) }), [
      "Between 6 am and 12 pm, the quietest three hours in a row are 9 am to 12 pm, with 90 of 280 check-ins (32%), all days of the week together.",
    ]);
  });
  it("names the earlier of two stretches with the same number", () => {
    // 8 am to 11 am and 2 pm to 5 pm both hold 30.
    const hours = { 7: 100, 8: 10, 9: 10, 10: 10, 11: 50, 12: 50, 13: 50, 14: 10, 15: 10, 16: 10, 17: 100 };
    assert.match(texts({ hours: onMonday(hours) })[0], /are 8 am to 11 am, with 30 of 410 /);
  });
});

describe("all of them", () => {
  const firstWords = (list: string[]) => list.map((text) => text.split(" ").slice(0, 3).join(" "));

  it("come in the order of the definitions", () => {
    const list = insights(EVERYTHING);
    assert.deepEqual(firstWords(list.map(({ text }) => text)), [
      "9 members with",
      "27 members have",
      "₹20,500 of the",
      "Among lead sources",
      "Plans renewed, by",
      "Between 6 am",
    ]);
    // The panel groups them by scope. It keeps this order only while each scope comes in one piece.
    assert.deepEqual(list.map(({ scope }) => scope), ["today", "today", "today", "revenue", "members", "members"]);
  });

  it("give nothing when there is nothing to go on", () => {
    assert.deepEqual(insights({}), []);
    assert.deepEqual(insights({ sources: [], trainers: [], hours: [] }), []);
  });

  it("do not compare lead sources when one is chosen, and then link only to the members they can name", () => {
    const list = insights(EVERYTHING, { ...FILTERS, source: "referral" });
    assert.deepEqual(firstWords(list.map(({ text }) => text)), ["9 members with", "27 members have", "₹20,500 of the", "Plans renewed, by", "Between 6 am"]);
    assert.deepEqual(firstWords(list.filter(({ link }) => link).map(({ text }) => text)), ["9 members with"]);
  });

  it("do not compare trainers when one is chosen", () => {
    const list = texts(EVERYTHING, { ...FILTERS, trainer: TRAINER });
    assert.deepEqual(firstWords(list), ["9 members with", "27 members have", "₹20,500 of the", "Among lead sources", "Between 6 am"]);
  });

  it("show no money to the front desk and trainers, who get no money numbers", () => {
    const { days, memberIds } = EVERYTHING.notVisiting!;
    const theirs: InsightNumbers = { notVisiting: { days, memberIds, worth: undefined }, trainers: EVERYTHING.trainers, hours: EVERYTHING.hours };
    for (const role of ["frontdesk", "trainer"] as const) {
      const list = insights(theirs, FILTERS, role);
      assert.equal(list.length, 3);
      for (const { text, link } of list) {
        assert.doesNotMatch(`${text} ${link?.opens} ${link?.href}`, /₹|rupee|worth|revenue|due|97,?100/i);
      }
    }
  });
});
