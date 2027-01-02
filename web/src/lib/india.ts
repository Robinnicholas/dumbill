import type { Day } from "./types.ts";

// The gym runs on India time. These helpers give the Indian calendar day and
// clock time for an instant, whatever timezone the server itself is set to.
const ZONE = "Asia/Kolkata";

const dayFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const timeFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** The calendar day in India at this instant, as YYYY-MM-DD. */
export function indiaDay(at: Date = new Date()): Day {
  return dayFormat.format(at);
}

/** The clock time in India at this instant, as HH:MM. */
export function indiaTime(at: Date = new Date()): string {
  return timeFormat.format(at);
}

/** The instant a calendar day begins in India. */
export function indiaDayStart(day: Day): Date {
  return new Date(`${day}T00:00:00+05:30`);
}

/** True for a real calendar day written as YYYY-MM-DD. */
export function isDay(value: unknown): value is Day {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}
