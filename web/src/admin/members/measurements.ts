import type { Day } from "../../lib/types.ts";
import type { Measurement } from "../../payload-types.ts";

export interface Reading {
  day: Day;
  value: number;
}

/** The readings of one measure, oldest first. A visit where only the other one was taken is left out. */
export function readingsOf(measurements: Pick<Measurement, "day" | "weightKg" | "waistCm">[], what: "weightKg" | "waistCm"): Reading[] {
  return measurements.flatMap(({ day, [what]: value }) => (typeof value === "number" ? [{ day, value }] : []));
}

/** How the latest reading differs from the first, to one decimal. Null when there is only one. */
export function changeSinceFirst(readings: Reading[]): number | null {
  if (readings.length < 2) return null;
  return Math.round((readings[readings.length - 1].value - readings[0].value) * 10) / 10;
}
