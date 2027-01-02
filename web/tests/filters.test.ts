// The dashboard's filters: what a URL turns into, and back. The expected days come from
// docs/metric-definitions.md. No database. Everything runs in several timezones, because
// a server is rarely set to India's.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { bucketFor, canCompare, type Filters, filtersToQuery, parseFilters, previousPeriod, RANGES } from "../src/server/filters.ts";

const TODAY = "2027-01-30";
const PLAN = "0b0e7c1e-5d0c-4f5e-9a55-0d8f3f0f1a11";
const TRAINER = "7f9619ff-8b86-4d01-b42d-00cf4fc964ff";

const period = ({ from, to, range }: Filters) => ({ from, to, range });
const parse = (query: string, today = TODAY) => parseFilters(Object.fromEntries(new URLSearchParams(query)), today);

// Los Angeles changes its clocks on 2027-03-14 and 2027-11-07, and Kiritimati is 14 hours ahead of UTC.
// Each with its minutes behind UTC on 1 January.
const ZONES: [string, number][] = [
  ["Asia/Kolkata", -330],
  ["UTC", 0],
  ["America/Los_Angeles", 480],
  ["Pacific/Kiritimati", -840],
];

for (const [zone, offset] of ZONES) {
  describe(`filters with the server in ${zone}`, () => {
    const was = process.env.TZ;
    before(() => {
      process.env.TZ = zone;
      assert.equal(new Date(2027, 0, 1).getTimezoneOffset(), offset, "the timezone really changed");
    });
    after(() => {
      if (was === undefined) delete process.env.TZ;
      else process.env.TZ = was;
    });

    it("turns each preset into its first and last day", () => {
      const expected: Record<string, [string, string]> = {
        "7d": ["2027-01-24", "2027-01-30"],
        "30d": ["2027-01-01", "2027-01-30"],
        "90d": ["2026-11-02", "2027-01-30"],
        month: ["2027-01-01", "2027-01-30"],
        "last-month": ["2026-12-01", "2026-12-31"],
        "12m": ["2026-01-31", "2027-01-30"],
      };
      assert.deepEqual(Object.keys(expected), RANGES.map((range) => range.id));
      for (const [range, [from, to]] of Object.entries(expected)) {
        assert.deepEqual(period(parse(`range=${range}`)), { from, to, range });
      }
    });

    it("counts presets correctly at the ends of months, in a leap year and when clocks change", () => {
      assert.deepEqual(period(parse("range=month", "2027-02-01")), { from: "2027-02-01", to: "2027-02-01", range: "month" });
      assert.deepEqual(period(parse("range=last-month", "2028-03-31")), { from: "2028-02-01", to: "2028-02-29", range: "last-month" });
      assert.deepEqual(period(parse("range=12m", "2028-02-29")), { from: "2027-03-01", to: "2028-02-29", range: "12m" });
      assert.deepEqual(period(parse("range=7d", "2027-03-17")), { from: "2027-03-11", to: "2027-03-17", range: "7d" });
      assert.deepEqual(period(parse("range=7d", "2027-11-10")), { from: "2027-11-04", to: "2027-11-10", range: "7d" });
    });

    it("uses the last 30 days when there is no range, or one it does not know", () => {
      const usual = { from: "2027-01-01", to: "2027-01-30", range: "30d" };
      const rubbish = ["", "range=", "range=forever", "range=custom", "from=2027-01-05", "to=2027-01-05", "from=5 Jan&to=6 Jan"];
      rubbish.push("from=2027-02-30&to=2027-03-01", "from=2027-1-5&to=2027-1-9", "from=' or 1=1 --&to=2027-01-05");
      for (const query of rubbish) assert.deepEqual(period(parse(query)), usual, query);
      // A bad custom range falls back to the preset beside it.
      assert.equal(parse("range=7d&from=rubbish&to=2027-01-05").range, "7d");
    });

    it("reads a custom range, whichever way round, and never past today", () => {
      const custom = (from: string, to: string) => ({ from, to, range: "custom" });
      assert.deepEqual(period(parse("from=2026-12-01&to=2026-12-31")), custom("2026-12-01", "2026-12-31"));
      assert.deepEqual(period(parse("from=2026-12-31&to=2026-12-01")), custom("2026-12-01", "2026-12-31"));
      assert.deepEqual(period(parse("from=2026-12-05&to=2026-12-05")), custom("2026-12-05", "2026-12-05"));
      assert.deepEqual(period(parse("range=7d&from=2026-12-01&to=2026-12-31")), custom("2026-12-01", "2026-12-31"));
      assert.deepEqual(period(parse("from=2027-01-20&to=2027-02-20")), custom("2027-01-20", TODAY));
      assert.deepEqual(period(parse("from=2027-02-20&to=2027-01-20")), custom("2027-01-20", TODAY));
      assert.deepEqual(period(parse("from=2027-02-10&to=2027-02-20")), custom(TODAY, TODAY));
    });

    it("keeps known filters and ignores the rest", () => {
      const all = parse(`plan=${PLAN}&trainer=${TRAINER}&source=walk-in&method=upi`);
      assert.deepEqual([all.plan, all.trainer, all.source, all.method], [PLAN, TRAINER, "walk-in", "upi"]);
      const none = parse(`plan=gold&trainer=${TRAINER}x&source=Walk-in&method=cheque&gym=${PLAN}`);
      assert.deepEqual(none, { from: "2027-01-01", to: "2027-01-30", range: "30d" });
      assert.equal(parse(`plan=${PLAN}' or '1'='1`).plan, undefined);
      // The same name twice in a URL arrives as a list. The first one counts.
      const twice = parseFilters({ range: ["7d", "90d"], method: ["cash", "upi"], plan: [] }, TODAY);
      assert.deepEqual([twice.range, twice.method, twice.plan], ["7d", "cash", undefined]);
    });

    it("compares with the same number of days just before", () => {
      assert.deepEqual(previousPeriod({ from: "2027-01-01", to: "2027-01-30", range: "custom" }), { from: "2026-12-02", to: "2026-12-31" });
      assert.deepEqual(previousPeriod({ from: "2027-01-05", to: "2027-01-05", range: "custom" }), { from: "2027-01-04", to: "2027-01-04" });
      assert.deepEqual(previousPeriod({ from: "2028-03-01", to: "2028-03-31", range: "custom" }), { from: "2028-01-30", to: "2028-02-29" });
      // Across both clock changes in Los Angeles.
      assert.deepEqual(previousPeriod({ from: "2027-03-14", to: "2027-03-14", range: "custom" }), { from: "2027-03-13", to: "2027-03-13" });
      assert.deepEqual(previousPeriod({ from: "2027-03-10", to: "2027-03-19", range: "custom" }), { from: "2027-02-28", to: "2027-03-09" });
      assert.deepEqual(previousPeriod({ from: "2027-11-05", to: "2027-11-09", range: "custom" }), { from: "2027-10-31", to: "2027-11-04" });
    });

    it("compares this month with the same days of the month before, and last month with the whole month before it", () => {
      const before = (today: string, range: string) => previousPeriod(parse(`range=${range}`, today));
      assert.deepEqual(before("2027-01-02", "month"), { from: "2026-12-01", to: "2026-12-02" });
      assert.deepEqual(before("2027-01-01", "month"), { from: "2026-12-01", to: "2026-12-01" });
      assert.deepEqual(before("2027-07-31", "month"), { from: "2027-06-01", to: "2027-06-30" });
      // February is shorter: its last day stands for the 29th, 30th and 31st of March.
      for (const today of ["2027-03-28", "2027-03-29", "2027-03-30", "2027-03-31"]) {
        assert.deepEqual(before(today, "month"), { from: "2027-02-01", to: "2027-02-28" }, today);
      }
      assert.deepEqual(before("2028-03-31", "month"), { from: "2028-02-01", to: "2028-02-29" });
      // Across the clock change in Los Angeles on 14 March.
      assert.deepEqual(before("2027-03-20", "month"), { from: "2027-02-01", to: "2027-02-20" });

      assert.deepEqual(before("2027-01-02", "last-month"), { from: "2026-11-01", to: "2026-11-30" });
      assert.deepEqual(before("2027-03-31", "last-month"), { from: "2027-01-01", to: "2027-01-31" });
      assert.deepEqual(before("2028-04-15", "last-month"), { from: "2028-02-01", to: "2028-02-29" });

      // The other presets, and the same days typed in by hand, keep the plain rule.
      assert.deepEqual(before("2027-01-02", "7d"), { from: "2026-12-20", to: "2026-12-26" });
      assert.deepEqual(before("2027-01-02", "30d"), { from: "2026-11-04", to: "2026-12-03" });
      assert.deepEqual(previousPeriod(parse("from=2027-01-01&to=2027-01-02", "2027-01-02")), { from: "2026-12-30", to: "2026-12-31" });
      assert.deepEqual(previousPeriod(parse("from=2026-12-01&to=2026-12-31", "2027-01-02")), { from: "2026-10-31", to: "2026-11-30" });
    });

    it("compares only when the gym's records cover the whole period before", () => {
      const january = { from: "2027-01-01", to: "2027-01-30", range: "custom" } as const;
      // The period before is 2 to 31 December.
      assert.equal(canCompare(january, "2026-12-02"), true);
      assert.equal(canCompare(january, "2026-03-15"), true);
      assert.equal(canCompare(january, "2026-12-03"), false);
      assert.equal(canCompare(january, "2027-01-10"), false);
      // A gym with nothing on record has nothing that could look like growth.
      assert.equal(canCompare(january, null), true);
      // A gym whose records begin 99 days before today: the long presets reach back past them.
      const comparable = RANGES.filter(({ id }) => canCompare(parse(`range=${id}`), "2026-10-23")).map(({ id }) => id);
      assert.deepEqual(comparable, ["7d", "30d", "month", "last-month"]);
    });

    it("draws up to 31 days by day, up to 182 by week, and longer by month", () => {
      assert.equal(bucketFor({ from: "2027-01-01", to: "2027-01-01" }), "day");
      assert.equal(bucketFor({ from: "2027-03-01", to: "2027-03-31" }), "day");
      assert.equal(bucketFor({ from: "2027-03-01", to: "2027-04-01" }), "week");
      assert.equal(bucketFor({ from: "2027-01-01", to: "2027-07-01" }), "week", "182 days");
      assert.equal(bucketFor({ from: "2027-01-01", to: "2027-07-02" }), "month", "183 days");
      assert.equal(bucketFor(parse("range=12m")), "month");
    });

    it("comes back the same after a trip through the URL", () => {
      const queries = RANGES.map((range) => `range=${range.id}`);
      queries.push("", "from=2026-12-01&to=2026-12-31", "from=2027-02-20&to=2027-01-20");
      for (const query of queries) {
        for (const rest of ["", `&plan=${PLAN}&trainer=${TRAINER}&source=google&method=bank`]) {
          const filters = parse(query + rest);
          assert.deepEqual(parse(filtersToQuery(filters)), filters, query + rest);
        }
      }
      assert.equal(filtersToQuery(parse("")), "", "the usual view has a clean address");
      assert.equal(filtersToQuery(parse("range=7d&method=upi")), "range=7d&method=upi");
      assert.equal(filtersToQuery({ ...parse("range=7d&method=upi"), method: undefined }), "range=7d", "one filter cleared");
    });
  });
}

// docs/metric-definitions.md: "a `from` before 2000-01-01 [is read] as 2000-01-01".
describe("a range that begins before 2000", () => {
  it("begins on 1 January 2000 instead, so a mistyped year does not draw thousands of steps", () => {
    const expected = { from: "2000-01-01", to: "2026-12-31", range: "custom" };
    for (const from of ["1999-12-31", "1026-12-01", "0206-12-01"]) {
      assert.deepEqual(period(parse(`from=${from}&to=2026-12-31`)), expected, from);
      assert.deepEqual(period(parse(`from=2026-12-31&to=${from}`)), expected, `${from}, the other way round`);
    }
    assert.deepEqual(period(parse("from=2000-01-01&to=2000-01-02")), { from: "2000-01-01", to: "2000-01-02", range: "custom" });
  });

  it("and so does one that also ends before it", () => {
    for (const query of ["from=1990-01-01&to=1995-01-01", "from=1995-01-01&to=1990-01-01", "from=1999-12-31&to=1999-12-31"]) {
      const { from, to } = parse(query);
      assert.ok(from >= "2000-01-01", `${query} gives a period that begins on ${from}`);
      assert.ok(from <= to, `${query} gives ${from} to ${to}`);
    }
  });
});
