import { addDays, addMonths, diffDays } from "../lib/dates.ts";
import { isDay } from "../lib/india.ts";
import type { Day } from "../lib/types.ts";
import { isUuid } from "../lib/uuid.ts";

// The dashboard's filters. They live in the URL, so a reload or a shared link shows the same thing.
//   ?range=30d            one of the presets below (the default), or
//   ?from=2026-12-01&to=2026-12-31
//   &plan=<id>&trainer=<id>&source=instagram&method=upi

export const RANGES = [
  { id: "7d", label: "Last 7 days" },
  { id: "30d", label: "Last 30 days" },
  { id: "90d", label: "Last 90 days" },
  { id: "month", label: "This month" },
  { id: "last-month", label: "Last month" },
  { id: "12m", label: "Last 12 months" },
] as const;

export type RangeId = (typeof RANGES)[number]["id"];

export const SOURCES = ["walk-in", "website", "phone", "instagram", "referral", "google"] as const;
export const METHODS = ["cash", "upi", "card", "bank"] as const;
export type Source = (typeof SOURCES)[number];
export type Method = (typeof METHODS)[number];

export interface Filters {
  /** First and last day of the period, both included. */
  from: Day;
  to: Day;
  /** The preset in use, or "custom" when from and to were given. */
  range: RangeId | "custom";
  plan?: string;
  trainer?: string;
  source?: Source;
  method?: Method;
}

export type SearchParams = Record<string, string | string[] | undefined>;

const EARLIEST: Day = "2000-01-01";

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function rangeDays(range: RangeId, today: Day): { from: Day; to: Day } {
  const monthStart = `${today.slice(0, 8)}01`;
  switch (range) {
    case "7d":
      return { from: addDays(today, -6), to: today };
    case "30d":
      return { from: addDays(today, -29), to: today };
    case "90d":
      return { from: addDays(today, -89), to: today };
    case "month":
      return { from: monthStart, to: today };
    case "last-month":
      return { from: addMonths(monthStart, -1), to: addDays(monthStart, -1) };
    case "12m":
      return { from: addDays(addMonths(today, -12), 1), to: today };
  }
}

/** Reads the filters from the URL. Anything unreadable is ignored, so a bad link still shows a page. */
export function parseFilters(params: SearchParams, today: Day): Filters {
  const from = one(params.from);
  const to = one(params.to);
  const preset = RANGES.find((r) => r.id === one(params.range))?.id ?? "30d";
  let days: Pick<Filters, "from" | "to" | "range"> = { ...rangeDays(preset, today), range: preset };
  if (isDay(from) && isDay(to)) {
    const [early, last] = from <= to ? [from, to] : [to, from];
    // A mistyped year would otherwise draw thousands of empty chart steps.
    const first = early < EARLIEST ? EARLIEST : early;
    const end = last < EARLIEST ? EARLIEST : last;
    days = { from: first, to: end > today ? today : end, range: "custom" };
    if (days.from > days.to) days.from = days.to;
  }

  const filters: Filters = { ...days };
  const plan = one(params.plan);
  const trainer = one(params.trainer);
  const source = one(params.source);
  const method = one(params.method);
  if (isUuid(plan)) filters.plan = plan;
  if (isUuid(trainer)) filters.trainer = trainer;
  if (SOURCES.includes(source as Source)) filters.source = source as Source;
  if (METHODS.includes(method as Method)) filters.method = method as Method;
  return filters;
}

/**
 * The period a period is compared with: the same number of days, ending the day before it starts.
 * The month presets differ, because two days of a month beside the 31 before them read as a collapse:
 * "This month" is compared with the same days of the month before (up to its last day when it is
 * shorter), and "Last month" with the whole month before it.
 */
export function previousPeriod(filters: Pick<Filters, "from" | "to" | "range">): { from: Day; to: Day } {
  if (filters.range === "month") return { from: addMonths(filters.from, -1), to: addMonths(filters.to, -1) };
  if (filters.range === "last-month") return { from: addMonths(filters.from, -1), to: addDays(filters.from, -1) };
  const length = diffDays(filters.to, filters.from) + 1;
  return { from: addDays(filters.from, -length), to: addDays(filters.from, -1) };
}

/**
 * Whether the period can be compared with the one before it. It cannot when that period starts
 * before the gym's first record: against days with nothing on record, everything looks like growth.
 */
export function canCompare(filters: Pick<Filters, "from" | "to" | "range">, recordsFrom: Day | null | undefined): boolean {
  return !recordsFrom || previousPeriod(filters).from >= recordsFrom;
}

/** These filters as a query string, for links that should keep them. Change a copy of the filters first to set or clear one. */
export function filtersToQuery(filters: Filters): string {
  const query = new URLSearchParams();
  if (filters.range === "custom") {
    query.set("from", filters.from);
    query.set("to", filters.to);
  } else if (filters.range !== "30d") {
    query.set("range", filters.range);
  }
  for (const key of ["plan", "trainer", "source", "method"] as const) {
    const value = filters[key];
    if (value) query.set(key, value);
  }
  return query.toString();
}

/** Which size of step a chart over this period uses. */
export type Bucket = "day" | "week" | "month";

export function bucketFor(filters: Pick<Filters, "from" | "to">): Bucket {
  const length = diffDays(filters.to, filters.from) + 1;
  return length <= 31 ? "day" : length <= 182 ? "week" : "month";
}
