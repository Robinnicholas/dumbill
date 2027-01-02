import { addDays, diffDays, weekdayOf } from "../lib/dates.ts";
import type { Day } from "../lib/types.ts";
import { isSunday } from "./clock.ts";
import type { Random } from "./random.ts";

// The year as a neighbourhood gym in India sees it: a rush in January, a thin monsoon,
// a lift before the festivals, quiet again around Diwali. January comes first in each list.

/** How many people ask about joining. */
const DEMAND = [2.0, 1.3, 1.0, 1.1, 0.95, 0.65, 0.55, 0.75, 1.2, 1.35, 0.8, 0.95];
/** How faithfully members turn up. */
const TURNOUT = [1.04, 1.03, 1.0, 0.98, 0.95, 0.92, 0.88, 0.91, 0.99, 0.97, 0.92, 0.96];
/** Added to the chance that a member renews. */
const RENEWALS = [0.05, 0.03, 0, 0, -0.03, -0.07, -0.09, -0.03, 0.04, 0.04, -0.03, 0];

/** The same by weekday, Sunday first: good intentions on Monday, other plans by Friday. */
const WEEK_TURNOUT = [1, 1.08, 1.06, 0.99, 0.97, 0.93, 1];

interface Festival {
  /** The part of the usual crowd that still trains on the day itself, and on the day before and after. */
  share: number;
  around: number;
  days: string[];
}

// The app has no way to say that the gym was closed, and would count a closed day as a missed
// day for everybody who plans to train then. So the gym opens on festivals, and few people come.
//
// Dates of the moving festivals: drikpanchang.com, Indian calendar for Bengaluru, 2025 to 2028,
// looked up on 2 January 2027. The history reaches 400 days back, so a demo given in 2029 needs
// another year here. Without it those festivals pass like ordinary days and nothing breaks.
const FESTIVALS: Festival[] = [
  { /* Diwali */ share: 0.35, around: 0.65, days: ["2025-10-20", "2026-11-08", "2027-10-29", "2028-10-17"] },
  { /* Dussehra, after Ayudha Puja */ share: 0.45, around: 0.75, days: ["2025-10-02", "2026-10-20", "2027-10-09", "2028-09-27"] },
  { /* Ganesh Chaturthi */ share: 0.45, around: 0.9, days: ["2025-08-27", "2026-09-14", "2027-09-04", "2028-08-23"] },
  { /* Holi */ share: 0.55, around: 1, days: ["2025-03-14", "2026-03-04", "2027-03-22", "2028-03-11"] },
  { /* Independence Day */ share: 0.55, around: 1, days: ["08-15"] },
  { /* Christmas */ share: 0.5, around: 0.85, days: ["12-25"] },
  { /* New Year's Day */ share: 0.6, around: 0.85, days: ["01-01"] },
];

const monthOf = (day: Day) => Number(day.slice(5, 7)) - 1;

/** 1 on an ordinary day, less on a festival and on the days beside it. */
export function festivalShare(day: Day): number {
  const beside = [addDays(day, -1), addDays(day, 1)];
  const falls = (festival: Festival, on: Day) => festival.days.some((date) => on.endsWith(date));
  return Math.min(...FESTIVALS.map((f) => (falls(f, day) ? f.share : beside.some((on) => falls(f, on)) ? f.around : 1)));
}

export const turnout = (day: Day) => TURNOUT[monthOf(day)] * WEEK_TURNOUT[weekdayOf(day)] * festivalShare(day);
export const renewalMood = (day: Day) => RENEWALS[monthOf(day)];

/** The New Year and festival offers run in January, September and October. */
export const offerSeason = (day: Day) => [0, 8, 9].includes(monthOf(day));

/** Spreads this many newcomers over the days, more on the busy ones. Always exactly `count`. */
export function newcomerDays(count: number, from: Day, until: Day, rng: Random): Day[] {
  const days = Array.from({ length: diffDays(until, from) + 1 }, (_, i) => addDays(from, i));
  const weights = days.map((day) => DEMAND[monthOf(day)] * (isSunday(day) ? 0.45 : 1) * (0.6 + rng.next() * 0.8));
  const total = weights.reduce((sum, w) => sum + w, 0);

  const out: Day[] = [];
  let index = 0;
  let passed = weights[0];
  for (let i = 0; i < count; i++) {
    const target = ((i + rng.next()) / count) * total;
    while (passed < target && index < days.length - 1) passed += weights[++index];
    out.push(days[index]);
  }
  return out;
}
