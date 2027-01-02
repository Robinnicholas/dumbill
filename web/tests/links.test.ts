// The dashboard's links: the list behind a number shows the same records, or there is no link.
// No database. Each list URL is read back into its conditions, the way Payload's list view reads it.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { dashboardLinks } from "../src/admin/dashboard/links.ts";
import { type Filters, SOURCES } from "../src/server/filters.ts";

const TODAY = "2027-01-30";
const PLAN = "0b0e7c1e-5d0c-4f5e-9a55-0d8f3f0f1a11";
const TRAINER = "7f9619ff-8b86-4d01-b42d-00cf4fc964ff";
const JANUARY: Filters = { from: "2027-01-01", to: TODAY, range: "30d" };
// The India day 1 January begins at 18:30 UTC the day before, and 30 January ends at 18:30 UTC.
const PAID_IN_JANUARY = ["paidAt greater_than_equal 2026-12-31T18:30:00.000Z", "paidAt less_than 2027-01-30T18:30:00.000Z"];

/** "members" and ["planEndsOn less_than 2027-01-30", ...] from a list URL, in order. */
function read(href: string | undefined): { list: string; conditions: string[] } {
  assert.ok(href, "there is a link");
  const url = new URL(href, "http://gym.test");
  const conditions: string[] = [];
  for (const [key, value] of url.searchParams) {
    const parts = /^where\[or\]\[0\]\[and\]\[\d+\]\[([\w.]+)\]\[(\w+)\]$/.exec(key);
    assert.ok(parts, `${key} is a condition`);
    const [, field, operator] = parts;
    // listLink puts "exists" before every comparison of days, for Payload's filter panel.
    const beside = operator === "exists" && [...url.searchParams.keys()].some((k) => k !== key && k.startsWith(key.slice(0, -"[exists]".length)));
    if (!beside) conditions.push(`${field} ${operator} ${value}`);
  }
  return { list: url.pathname.replace("/admin/collections/", ""), conditions };
}

/** Every link the dashboard makes to members, plans, payments or check-ins by a filter. */
function memberLinks(filters: Filters, role: "owner" | "trainer" = "owner") {
  const { leads, notVisiting, ...links } = dashboardLinks(filters, TODAY, role);
  const december = { from: "2026-12-01", to: "2026-12-31" };
  const made = {
    payments: [links.payments(filters), links.payments(december, { kind: "renewal" }), links.payments(filters, { plan: null }), links.payments(filters, { method: "upi" })],
    joined: [links.joined(filters), links.joined(december)],
    lapsed: [links.lapsed(filters), links.lapsed(december)],
    active: [links.active()],
    ended: [links.ended()],
    moneyDue: [links.moneyDue()],
    endingIn: [links.endingIn(7), links.endingIn(30)],
    checkIns: [links.checkIns()],
  } satisfies Record<keyof typeof links, unknown[]>;
  assert.deepEqual(Object.keys(made).sort(), Object.keys(links).sort(), "a new link is tested here too");
  return { leads, notVisiting, made };
}

describe("with a lead source chosen", () => {
  it("no link goes to members, plans, payments or check-ins, which cannot be filtered by it", () => {
    for (const source of SOURCES) {
      for (const more of [{}, { trainer: TRAINER }]) {
        const without = memberLinks({ ...JANUARY, ...more }).made;
        const chosen = memberLinks({ ...JANUARY, ...more, source }).made;
        for (const [name, links] of Object.entries(chosen)) {
          links.forEach((link, i) => assert.equal(link, undefined, `${name} ${i} with ${source}`));
          without[name as keyof typeof without].forEach((link, i) => assert.ok(link, `${name} ${i} is a link without a source`));
        }
      }
    }
  });

  it("the links to leads still work, and carry the source", () => {
    const { leads } = memberLinks({ ...JANUARY, source: "instagram" });
    const enquired = ["enquiredOn greater_than_equal 2027-01-01", "enquiredOn less_than_equal 2027-01-30"];
    assert.deepEqual(read(leads()), { list: "leads", conditions: [...enquired, "source equals instagram"] });
    assert.deepEqual(read(leads([["stage", "equals", "joined"]])), {
      list: "leads",
      conditions: [...enquired, "source equals instagram", "stage equals joined"],
    });
    assert.deepEqual(read(leads([], "google")).conditions, [...enquired, "source equals google"]);
  });
});

describe("without a lead source", () => {
  it("payments carry the period in India time and every filter that changes revenue", () => {
    const all = dashboardLinks({ ...JANUARY, plan: PLAN, trainer: TRAINER, method: "upi" }, TODAY, "owner");
    assert.deepEqual(read(all.payments(JANUARY)), {
      list: "payments",
      conditions: [...PAID_IN_JANUARY, "method equals upi", `membership.plan equals ${PLAN}`, `member.trainer equals ${TRAINER}`],
    });
    const links = dashboardLinks(JANUARY, TODAY, "owner");
    assert.deepEqual(read(links.payments(JANUARY)).conditions, PAID_IN_JANUARY);
    assert.deepEqual(read(links.payments(JANUARY, { plan: null })).conditions, [...PAID_IN_JANUARY, "membership exists false"]);
  });

  it("members, plans sold and check-ins are as the definitions say", () => {
    const links = dashboardLinks({ ...JANUARY, trainer: TRAINER }, TODAY, "owner");
    const theirs = `trainer equals ${TRAINER}`;
    assert.deepEqual(read(links.joined(JANUARY)), {
      list: "members",
      conditions: ["joinedOn greater_than_equal 2027-01-01", "joinedOn less_than_equal 2027-01-30", theirs],
    });
    assert.deepEqual(read(links.lapsed(JANUARY)), {
      list: "members",
      conditions: ["planEndsOn greater_than_equal 2027-01-01", "planEndsOn less_than_equal 2027-01-29", theirs],
    });
    assert.deepEqual(read(links.endingIn(30)?.href), {
      list: "members",
      conditions: ["planEndsOn greater_than_equal 2027-01-30", "planEndsOn less_than_equal 2027-03-01", theirs],
    });
    assert.deepEqual(read(links.moneyDue()?.href), { list: "members", conditions: ["dueAmount greater_than 0", theirs] });
    assert.deepEqual(read(links.ended()?.href), {
      list: "memberships",
      conditions: ["endsOn greater_than_equal 2027-01-01", "endsOn less_than_equal 2027-01-30", "cancelledOn exists false", `member.${theirs}`],
    });
    assert.deepEqual(read(links.checkIns()), {
      list: "attendance",
      conditions: ["day greater_than_equal 2027-01-01", "day less_than_equal 2027-01-30", `member.${theirs}`],
    });
  });

  it("there is still no link where no list shows the same rows", () => {
    assert.equal(dashboardLinks({ ...JANUARY, plan: PLAN }, TODAY, "owner").moneyDue(), undefined);
    assert.equal(dashboardLinks(JANUARY, TODAY, "trainer").ended(), undefined, "trainers may not open plans sold");
    assert.equal(dashboardLinks(JANUARY, TODAY, "owner").lapsed({ from: TODAY, to: TODAY }), undefined, "nobody has lapsed today yet");
  });
});

describe("the link of the members who are not coming", () => {
  const two = [TRAINER, PLAN];

  it("opens exactly the members of the sentence, whatever is filtered and for every role", () => {
    for (const filters of [JANUARY, { ...JANUARY, plan: PLAN, trainer: TRAINER }, { ...JANUARY, source: "instagram" }] satisfies Filters[]) {
      for (const role of ["owner", "manager", "frontdesk", "trainer"] as const) {
        const link = dashboardLinks(filters, TODAY, role).notVisiting(two);
        assert.deepEqual(read(link?.href), { list: "members", conditions: [`id in ${PLAN},${TRAINER}`] });
      }
    }
  });

  it("is not taken for the members list's own filter of ids, which keeps itself up to date with other people", () => {
    const { href } = dashboardLinks(JANUARY, TODAY, "owner").notVisiting(two)!;
    assert.deepEqual([...new URL(href, "http://gym.test").searchParams.keys()], ["where[or][0][and][0][id][exists]", "where[or][0][and][0][id][in]"]);
  });

  it("is left out for nobody, and for more members than an address can hold", () => {
    const { notVisiting } = dashboardLinks(JANUARY, TODAY, "owner");
    assert.equal(notVisiting([]), undefined);
    assert.ok(notVisiting(Array<string>(100).fill(PLAN)));
    assert.equal(notVisiting(Array<string>(101).fill(PLAN)), undefined);
  });
});
