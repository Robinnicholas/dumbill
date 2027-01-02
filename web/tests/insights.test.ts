// The sentences in the dashboard's panel "Worth a look": what each one says, when it is left out, and that
// no role gets money it may not see. The rules come from docs/metric-definitions.md, "Insights".
// No database: the numbers go in by hand.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type InsightNumbers, insightsFrom } from "../src/admin/dashboard/insights.ts";
import { dashboardLinks } from "../src/admin/dashboard/links.ts";
import type { Filters } from "../src/server/filters.ts";

const TODAY = "2027-01-30";
const FILTERS: Filters = { from: "2027-01-01", to: TODAY, range: "30d" };

type Role = Parameters<typeof dashboardLinks>[2];

function insights(numbers: InsightNumbers, role: Role = "owner") {
  return insightsFrom(numbers, dashboardLinks(FILTERS, TODAY, role));
}
const texts = (numbers: InsightNumbers) => insights(numbers).map(({ text }) => text);

const NINE = ["a", "b", "c", "d", "e", "f", "g", "h", "i"];
const EVERYTHING: InsightNumbers = {
  notVisiting: { days: 14, memberIds: NINE, worth: 97_100 },
  ending: { members: 27, worth: 1_08_500 },
  moneyDue: { amount: 46_400, members: 11 },
  oldMoneyDue: { amount: 20_500, members: 4 },
};

describe("1. paying but not coming", () => {
  it("says how many members and what their plans are worth", () => {
    assert.deepEqual(insights({ notVisiting: { days: 14, memberIds: NINE, worth: 97_100 } }), [
      {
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

describe("all of them", () => {
  const firstWords = (list: string[]) => list.map((text) => text.split(" ").slice(0, 3).join(" "));

  it("come in the order of the definitions", () => {
    assert.deepEqual(firstWords(texts(EVERYTHING)), ["9 members with", "27 members have", "₹20,500 of the"]);
  });

  it("give nothing when there is nothing to go on", () => {
    assert.deepEqual(insights({}), []);
  });

  it("show no money to the front desk and trainers, who get no money numbers", () => {
    const { days, memberIds } = EVERYTHING.notVisiting!;
    for (const role of ["frontdesk", "trainer"] as const) {
      const list = insights({ notVisiting: { days, memberIds, worth: undefined } }, role);
      assert.equal(list.length, 1);
      for (const { text, link } of list) {
        assert.doesNotMatch(`${text} ${link?.opens} ${link?.href}`, /₹|rupee|worth|revenue|due|97,?100/i);
      }
    }
  });
});
