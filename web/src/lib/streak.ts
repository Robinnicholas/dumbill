import { gym } from "../config/gym.ts";
import { addDays, weekdayOf, weekStart } from "./dates.ts";
import type { Day, Member } from "./types.ts";

export type Reward = (typeof gym.rewards)[number];

/** One missed week is forgiven in any four. */
const FORGIVE_EVERY = 4;

export interface Streak {
  /** Weeks on routine. Rest days never break it. */
  weeks: number;
  done: number;
  target: number;
  /** True when one missed week would still be forgiven. */
  restWeekLeft: boolean;
  next: Reward | null;
  /** Earned but not handed over yet. */
  due: Reward[];
}

function targetFor(member: Member, monday: Day): number {
  let n = 0;
  for (let i = 0; i < 7; i++) {
    const day = addDays(monday, i);
    if (day < member.startedOn) continue;
    if (member.pauses.some((p) => p.from <= day && day <= p.until)) continue;
    if (member.trainingDays.includes(weekdayOf(day))) n++;
  }
  return n;
}

export function streakOf(member: Member, today: Day): Streak {
  const thisMonday = weekStart(today);
  const visitsByWeek = new Map<Day, Set<Day>>();
  for (const v of member.visits) {
    const monday = weekStart(v);
    const days = visitsByWeek.get(monday) ?? new Set<Day>();
    days.add(v);
    visitsByWeek.set(monday, days);
  }

  let weeks = 0;
  let sinceMiss = FORGIVE_EVERY;
  for (let monday = weekStart(member.startedOn); monday < thisMonday; monday = addDays(monday, 7)) {
    const target = targetFor(member, monday);
    if (target === 0) continue; // fully paused
    if ((visitsByWeek.get(monday)?.size ?? 0) >= target) {
      weeks++;
      sinceMiss++;
    } else if (sinceMiss >= FORGIVE_EVERY - 1) {
      sinceMiss = 0;
    } else {
      weeks = 0;
      sinceMiss = FORGIVE_EVERY;
    }
  }

  const done = visitsByWeek.get(thisMonday)?.size ?? 0;
  const target = targetFor(member, thisMonday);
  if (target > 0 && done >= target) {
    weeks++;
    sinceMiss++;
  }

  return {
    weeks,
    done,
    target,
    restWeekLeft: sinceMiss >= FORGIVE_EVERY - 1,
    next: gym.rewards.find((r) => r.weeks > weeks) ?? null,
    due: gym.rewards.filter((r) => r.weeks <= weeks && !member.rewardsGiven.includes(r.weeks)),
  };
}
