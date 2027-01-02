// How numbers, days and phones are written on screen. One place, so every screen agrees.
export { rupees } from "../../config/gym.ts";
import { formatPhone } from "../../lib/actions.ts";
import { weekdayName, weekdayOf } from "../../lib/dates.ts";
import { indiaDay, indiaTime } from "../../lib/india.ts";
import type { Day } from "../../lib/types.ts";

export { formatPhone };
export { plural } from "../../lib/dates.ts";

// Written out, because the browser's own short names differ ("Sept").
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function dayMonth(day: Day): string {
  return `${Number(day.slice(8))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;
}

/** "2 Jan 2027", the way the back office writes every day. */
export function longDay(day: Day): string {
  return `${dayMonth(day)} ${day.slice(0, 4)}`;
}

/** "Sat 2 Jan", for a day close by, where the weekday helps more than the year. */
export function shortDay(day: Day): string {
  return `${weekdayName(weekdayOf(day))} ${dayMonth(day)}`;
}

/** "2 Jan 2027, 4:23 pm" in India, for a stored moment. */
export function dayTime(moment: string): string {
  const at = new Date(moment);
  return `${longDay(indiaDay(at))}, ${clock(indiaTime(at))}`;
}

const number = new Intl.NumberFormat("en-IN");

/** 125000 becomes 1,25,000. */
export function count(value: number): string {
  return number.format(value);
}

/** A share as a whole percentage. Returns a dash when there is nothing to divide by. */
export function percent(part: number, whole: number): string {
  return whole > 0 ? `${Math.round((part / whole) * 100)}%` : "–";
}

/** A stored 24-hour time: "18:05" becomes "6:05 pm". */
export function clock(time: string): string {
  const [hours, minutes] = time.split(":");
  const hour = Number(hours);
  return `${hour % 12 || 12}:${minutes} ${hour < 12 ? "am" : "pm"}`;
}

/** A WhatsApp number as people read it: 919876543210 becomes +91 98765 43210. */
export function whatsAppDigits(digits: string): string {
  return `+91 ${formatPhone(digits.slice(2))}`;
}

interface TermDays {
  startsOn: Day;
  endsOn: Day;
  cancelledOn?: Day | null;
}

/** Refunded before its first day, so it covers no day at all. The same rule as TERM_COUNTS in src/server/derived.ts. */
export function neverRan({ startsOn, cancelledOn }: TermDays): boolean {
  return !!cancelledOn && cancelledOn < startsOn;
}

/** Cut short by a refund. A plan refunded after its last day keeps the days it had, and one that never ran had none. */
export function endedEarly(term: TermDays): boolean {
  return !!term.cancelledOn && term.cancelledOn <= term.endsOn && !neverRan(term);
}

/** The days of a plan term in words. */
export function termDates(term: TermDays): string {
  return neverRan(term) ? `refunded before it started on ${longDay(term.startsOn)}` : `${longDay(term.startsOn)} to ${longDay(term.endsOn)}`;
}
