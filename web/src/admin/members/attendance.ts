import { isPaused } from "../../lib/attention.ts";
import { addDays, weekdayOf, weekStart } from "../../lib/dates.ts";
import type { Day, Member } from "../../lib/types.ts";

export type Mark = "came" | "missed" | "rest" | "away" | "paused" | "none";

/** The days a plan covers. A member who came back after a break has a gap between two of them. */
export interface Cover {
  startsOn: Day;
  endsOn: Day;
}

/** What one day was for a member. Today and days without a plan are never "missed", and no day is for a member under 18. */
export function markOf(member: Member, covers: Cover[], day: Day, today: Day): Mark {
  if (member.visits.includes(day)) return "came";
  if (day >= today || !covers.some((cover) => cover.startsOn <= day && day <= cover.endsOn)) return "none";
  if (member.under18) return "away";
  if (isPaused(member, day)) return "paused";
  return member.trainingDays.includes(weekdayOf(day)) ? "missed" : "rest";
}

/** Visits and planned days over the last 30 days. Today counts as planned only once they have come. */
export function last30Days(member: Member, covers: Cover[], today: Day): { visits: number; planned: number } {
  let visits = 0;
  let planned = 0;
  for (let back = 0; back < 30; back++) {
    const day = addDays(today, -back);
    const mark = markOf(member, covers, day, today);
    if (mark === "came") visits++;
    if (mark === "missed" || (mark === "came" && member.trainingDays.includes(weekdayOf(day)))) planned++;
  }
  return { visits, planned };
}

/** The Mondays of the last weeks, oldest first, this week included. */
export function lastMondays(today: Day, weeks: number): Day[] {
  const monday = weekStart(today);
  return Array.from({ length: weeks }, (_, i) => addDays(monday, 7 * (i - weeks + 1)));
}
