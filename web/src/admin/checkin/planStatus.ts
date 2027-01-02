import { diffDays } from "../../lib/dates.ts";
import type { Day } from "../../lib/types.ts";
import { longDay } from "../ui/format.ts";

/** How a member's plan stands today, in a few words, with the plate colour for how much it matters. */
export function planStatus({ planEndsOn }: { planEndsOn: Day | null }, today: Day, pausedUntil?: Day): { label: string; tone: string } {
  if (!planEndsOn) return { label: "No plan yet", tone: "p25" };
  if (pausedUntil) return { label: `Paused until ${longDay(pausedUntil)}`, tone: "p20" };
  const left = diffDays(planEndsOn, today);
  if (left < 0) return { label: `Ended ${longDay(planEndsOn)}`, tone: "p25" };
  if (left === 0) return { label: "Ends today", tone: "p15" };
  return { label: `Ends ${longDay(planEndsOn)}`, tone: left <= 7 ? "p15" : "p10" };
}
