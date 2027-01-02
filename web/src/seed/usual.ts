import { buildAttention, cameBack, type Names } from "../lib/attention.ts";
import { addDays, diffDays, weekdayOf } from "../lib/dates.ts";
import type { Day, GymState } from "../lib/types.ts";
import { type Life, memberOf, owed } from "./desk.ts";
import type { LeadRecord } from "./records.ts";

/** The app's own rules, before the gym and its staff are in the database. */
export const NAMES: Names = { gym: "Northline Fitness", trainer: (key) => ({ id: key, name: key }) };

const between = (n: number, min: number, max: number) => n >= min && n <= max;

/**
 * True when the totals of this year are ones that somebody who runs a gym would believe.
 * Every member is drawn alone, so on about one day in three chance adds up to something odd:
 * 24 people who owe money, or a follow-up list that nobody could work through in a day.
 */
export function looksUsual(lives: Life[], leads: LeadRecord[], today: Day): boolean {
  const state: GymState = {
    today, enquiries: [], checkins: [],
    members: lives.map(memberOf),
    tasks: lives.flatMap((life) => life.state.tasks),
  };
  const enquiries = leads.filter((l) => ["new", "contacted", "trial"].includes(l.stage) && l.followUpOn !== null && l.followUpOn <= today);
  const { contacted, returned } = cameBack(state);
  const debts = lives.flatMap((life) => life.record.terms.filter((t) => !t.cancelledOn && owed(life, t) > 0).slice(0, 1));
  const old = debts.filter((t) => diffDays(today, t.soldOn) >= 60);
  return (
    between(buildAttention(state, NAMES).length + enquiries.length, 24, 48) &&
    between(returned / contacted, 0.55, 0.7) &&
    between(debts.length, 10, 20) &&
    old.length <= 2 &&
    slowsDown(lives, today)
  );
}

/** Monday is the busiest day of the past year, and no day until Saturday is clearly busier than the one before. */
function slowsDown(lives: Life[], today: Day): boolean {
  const visits = [0, 0, 0, 0, 0, 0, 0];
  for (const life of lives) for (const day of memberOf(life).visits) if (day >= addDays(today, -364)) visits[weekdayOf(day)]++;
  const [, monday, ...rest] = visits;
  return rest.every((n, i) => n < monday && n <= visits[i + 1] * 1.08);
}
