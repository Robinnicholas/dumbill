import type { Filters } from "../../server/filters.ts";

// Which filter changes which number. This is the table in docs/metric-definitions.md.

type FilterName = "range" | "plan" | "trainer" | "source" | "method";

// For everything but leads, the lead source is that of the lead who became the member.
const APPLIES = {
  revenue: ["range", "plan", "trainer", "source", "method"],
  members: ["range", "plan", "trainer", "source"],
  leads: ["range", "source"],
  today: ["plan", "trainer", "source"],
} satisfies Record<string, FilterName[]>;

/** A group of numbers that take the same filters. `today` is always as of today, whatever the period. */
export type Scope = keyof typeof APPLIES;

const NAMES: Record<FilterName, string> = {
  range: "date range",
  plan: "plan",
  trainer: "trainer",
  source: "lead source",
  method: "payment method",
};

/** The filters somebody has chosen that do not change these numbers, in words. */
export function notAffectedBy(scope: Scope, filters: Filters): string[] {
  const applies: readonly FilterName[] = APPLIES[scope];
  return (Object.keys(NAMES) as FilterName[])
    .filter((name) => !applies.includes(name) && (name === "range" ? filters.range !== "30d" : filters[name]))
    .map((name) => NAMES[name]);
}
