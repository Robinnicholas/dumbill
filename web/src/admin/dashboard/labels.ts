import { METHOD_OPTIONS, SOURCE_OPTIONS, STAGE_OPTIONS } from "../../collections/fields.ts";
import type { Day } from "../../lib/types.ts";
import { RANGES, type Filters } from "../../server/filters.ts";
import { rupees } from "../ui/format.ts";

// Words for the values and periods on the dashboard and in the exports.

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function labelIn(options: readonly { label: string; value: string }[], value: string): string {
  return options.find((option) => option.value === value)?.label ?? value;
}

export const methodLabel = (value: string) => labelIn(METHOD_OPTIONS, value);
export const sourceLabel = (value: string) => labelIn(SOURCE_OPTIONS, value);
export const stageLabel = (value: string) => labelIn(STAGE_OPTIONS, value);

/** Rupees with the minus sign in front, for refunds: −₹1,500. */
export function money(amount: number): string {
  return amount < 0 ? `−${rupees(-amount)}` : rupees(amount);
}

/** "8 Jan" */
export function dayMonth(day: Day): string {
  return `${Number(day.slice(8))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;
}

/** "Jan", or "Jan 2027" */
export function monthName(day: Day, withYear = false): string {
  const month = MONTHS[Number(day.slice(5, 7)) - 1];
  return withYear ? `${month} ${day.slice(0, 4)}` : month;
}

/** "8 Jan 2027", "1 to 7 Dec 2026", "28 Nov to 4 Dec 2026" or "28 Dec 2026 to 3 Jan 2027" */
export function periodText({ from, to }: { from: Day; to: Day }): string {
  const end = `${dayMonth(to)} ${to.slice(0, 4)}`;
  if (from === to) return end;
  if (from.slice(0, 7) === to.slice(0, 7)) return `${Number(from.slice(8))} to ${end}`;
  if (from.slice(0, 4) === to.slice(0, 4)) return `${dayMonth(from)} to ${end}`;
  return `${dayMonth(from)} ${from.slice(0, 4)} to ${end}`;
}

/** 18 becomes "6 pm". */
export function hourText(hour: number): string {
  return `${hour % 12 || 12} ${hour % 24 < 12 ? "am" : "pm"}`;
}

export function rangeLabel(filters: Filters): string {
  return RANGES.find((range) => range.id === filters.range)?.label ?? periodText(filters);
}
