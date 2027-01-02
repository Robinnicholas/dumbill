import { weekdayOf } from "../lib/dates.ts";
import type { Day } from "../lib/types.ts";
import type { Random } from "./random.ts";
import type { Moment, StaffKey } from "./records.ts";

// When things happen during a day, in minutes after midnight, India time.
// The gym is open 5:30 to 22:00, and 6:00 to 12:00 on Sundays (src/config/gym.ts).

const clock = (n: number) => String(n).padStart(2, "0");

export function moment(day: Day, minute: number, second = 0): Moment {
  return `${day}T${clock(Math.floor(minute / 60))}:${clock(minute % 60)}:${clock(second)}+05:30`;
}

export function dayOf(at: Moment): Day {
  return at.slice(0, 10);
}

export function minuteOf(at: Moment): number {
  return Number(at.slice(11, 13)) * 60 + Number(at.slice(14, 16));
}

/** The same day, this many minutes later. */
export function later(at: Moment, minutes: number): Moment {
  return moment(dayOf(at), minuteOf(at) + minutes, Number(at.slice(17, 19)));
}

export const isSunday = (day: Day) => weekdayOf(day) === 0;

const between = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** The time of day somebody likes to train: most around 7:30, or around 7 after work. Few come in the afternoon. */
export function usualHour(rng: Random): number {
  const around = (from: number, to: number) => Math.round((rng.whole(from, to) + rng.whole(from, to)) / 2);
  const part = rng.weighted({ early: 46, midday: 8, evening: 46 });
  if (part === "early") return around(340, 560);
  if (part === "midday") return rng.whole(570, 990);
  return around(1000, 1275);
}

/** When a member who usually comes at `usual` walks in on this day. */
export function arrival(day: Day, usual: number, rng: Random): number {
  if (isSunday(day)) return usual < 600 ? between(usual + rng.whole(20, 90), 365, 640) : rng.whole(420, 680);
  return between(usual + rng.whole(-14, 14) + rng.whole(-14, 14), 332, 1300);
}

/** The desk works through the follow-up list late in the morning. */
export function followUpMinute(day: Day, rng: Random): number {
  return isSunday(day) ? rng.whole(560, 685) : rng.whole(655, 800);
}

/** Business at the desk with somebody who did not train that day. Always after the follow-ups. */
export function deskMinute(day: Day, rng: Random): number {
  return isSunday(day) ? rng.whole(692, 712) : rng.whole(900, 1230);
}

/** Who is on the desk. The manager covers Sundays and some weekday shifts. */
export function atDesk(day: Day, rng: Random): StaffKey {
  return isSunday(day) || rng.chance(0.14) ? "manager" : "desk";
}
