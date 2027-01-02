import { diffDays } from "../../lib/dates.ts";
import type { Day } from "../../lib/types.ts";
import { longDay } from "../ui/format.ts";

export type PillTone = "success" | "warning" | "error" | "light-gray";

/** How a member's plan stands today, in a few words, with the style of Payload's Pill for how much it matters. */
export function planStatus({ planEndsOn }: { planEndsOn: Day | null }, today: Day, pausedUntil?: Day): { label: string; tone: PillTone } {
  if (!planEndsOn) return { label: "No plan yet", tone: "error" };
  if (pausedUntil) return { label: `Paused until ${longDay(pausedUntil)}`, tone: "light-gray" };
  const left = diffDays(planEndsOn, today);
  if (left < 0) return { label: `Ended ${longDay(planEndsOn)}`, tone: "error" };
  if (left === 0) return { label: "Ends today", tone: "warning" };
  return { label: `Ends ${longDay(planEndsOn)}`, tone: left <= 7 ? "warning" : "success" };
}
