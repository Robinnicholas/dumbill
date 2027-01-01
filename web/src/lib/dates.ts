import type { Day, Weekday } from "./types.ts";

const NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/** Monday first, the way a training week is read. */
export const WEEK: readonly Weekday[] = [1, 2, 3, 4, 5, 6, 0];

export function toDay(date: Date): Day {
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${m}-${d}`;
}

// Noon keeps day arithmetic safe if the clock ever shifts.
function toDate(day: Day): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d, 12);
}

export function addDays(day: Day, n: number): Day {
  const date = toDate(day);
  date.setDate(date.getDate() + n);
  return toDay(date);
}

/** Same date n months later, or the last day of that month if it is shorter. */
export function addMonths(day: Day, n: number): Day {
  const date = toDate(day);
  const wanted = date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth() + n);
  const last = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  date.setDate(Math.min(wanted, last));
  return toDay(date);
}

/** Days from b to a. Positive when a is later. */
export function diffDays(a: Day, b: Day): number {
  return Math.round((toDate(a).getTime() - toDate(b).getTime()) / 86_400_000);
}

export function weekdayOf(day: Day): Weekday {
  return toDate(day).getDay() as Weekday;
}

export function weekStart(day: Day): Day {
  return addDays(day, -((weekdayOf(day) + 6) % 7));
}

export function weekdayName(weekday: Weekday): string {
  return NAMES[weekday];
}

/** "Fri 8 Jan" */
export function shortDay(day: Day): string {
  const date = toDate(day);
  const month = date.toLocaleString("en-IN", { month: "short" });
  return `${NAMES[date.getDay()]} ${date.getDate()} ${month}`;
}

/** "8 January 2027" */
export function longDay(day: Day): string {
  const date = toDate(day);
  return `${date.getDate()} ${date.toLocaleString("en-IN", { month: "long" })} ${date.getFullYear()}`;
}

export function listWeekdays(days: readonly Weekday[]): string {
  return WEEK.filter((d) => days.includes(d)).map(weekdayName).join(", ");
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
