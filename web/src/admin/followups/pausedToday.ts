import type { Day, GymState, Member } from "../../lib/types.ts";

/** Members whose plan is on pause today, with the last day of the pause. */
export function pausedToday({ members, today }: GymState): { member: Member; until: Day }[] {
  return members.flatMap((member) => {
    const pause = member.pauses.find((one) => one.from <= today && today <= one.until);
    return pause ? [{ member, until: pause.until }] : [];
  });
}
