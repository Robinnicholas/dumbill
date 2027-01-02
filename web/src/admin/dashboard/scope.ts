import type { Filters } from "../../server/filters.ts";

// Which filter of the dashboard changes which number. The whole table is in docs/metric-definitions.md.

type FilterName = "range" | "plan" | "trainer";

const APPLIES = {
  revenue: ["range", "plan", "trainer"],
  members: ["range", "plan", "trainer"],
  leads: ["range"],
  today: ["plan", "trainer"],
} satisfies Record<string, FilterName[]>;

/** A group of numbers that take the same filters. `today` is always as of today, whatever the period. */
export type Scope = keyof typeof APPLIES;

/** The chosen filters that do not change these numbers, in words. What is always as of today says so itself. */
export function notAffectedBy(scope: Scope, filters: Filters): string[] {
  const applies: readonly FilterName[] = APPLIES[scope];
  return (["plan", "trainer"] as const).filter((name) => !applies.includes(name) && filters[name]);
}
