import { isPaused } from "../../lib/attention.ts";
import { weekdayOf } from "../../lib/dates.ts";
import type { GymState } from "../../lib/types.ts";

/** Members with a running plan who train on this weekday, and how many of them have come so far. */
export function plannedToday({ today, members }: GymState): { planned: number; came: number } {
  const planned = members.filter(
    (member) =>
      member.startedOn <= today && member.expiresOn >= today && !isPaused(member, today) && member.trainingDays.includes(weekdayOf(today)),
  );
  return { planned: planned.length, came: planned.filter((member) => member.visits.includes(today)).length };
}
