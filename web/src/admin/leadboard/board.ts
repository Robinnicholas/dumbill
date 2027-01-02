import type { Where } from "payload";
import { LOST_REASON_OPTIONS, STAGE_OPTIONS } from "../../collections/fields.ts";
import { addDays } from "../../lib/dates.ts";
import type { Day } from "../../lib/types.ts";
import type { Lead } from "../../payload-types.ts";
import { listLink } from "../ui/links.ts";

export type Stage = Lead["stage"];

export const STAGES = STAGE_OPTIONS as { value: Stage; label: string }[];
/** Joined and Lost keep growing, so the board shows only what is recent. */
export const CLOSED_DAYS = 30;
const OPEN: Stage[] = ["new", "contacted", "trial"];

/** One lead as the board shows it. */
export interface Card {
  id: string;
  name: string;
  phone: string;
  stage: Stage;
  source: string;
  enquiredOn: Day | null;
  followUpOn: Day | null;
  trialOn: Day | null;
  closedOn: Day | null;
  lostReason: string | null;
  memberId: string | null;
}

/** The board's search, kept in the URL: ?q=<name or phone> */
export function readSearch(params: Record<string, string | string[] | undefined>): string {
  return typeof params.q === "string" ? params.q.trim().slice(0, 80) : "";
}

export function boardLink(q: string): string {
  return `/admin/lead-board${q ? `?${new URLSearchParams({ q })}` : ""}`;
}

/** Every open lead, and those who joined or were lost recently. */
export function boardQuery(q: string, today: Day): Where {
  const and: Where[] = [{ or: [{ stage: { in: OPEN } }, { closedOn: { greater_than_equal: addDays(today, -CLOSED_DAYS) } }] }];
  if (q) {
    // Phones are stored as ten digits, however they are typed here.
    const digits = q.replace(/\D/g, "").slice(-10);
    const byPhone = digits && !/\p{L}/u.test(q);
    and.push({ or: [{ name: { like: q } }, ...(byPhone ? [{ phone: { contains: digits } }] : [])] });
  }
  return { and };
}

/** All leads of a stage in Payload's list, with the same search as the board. */
export function fullList(stage: Stage, q: string): string {
  return listLink("leads", [["stage", "equals", stage]], q ? { search: q } : {});
}

/** The cards of one column: the next follow-up first, or the latest first once the lead is closed. */
export function inStage(cards: Card[], stage: Stage): Card[] {
  const found = cards.filter((card) => card.stage === stage);
  return isOpen(stage)
    ? found.sort((a, b) => (a.followUpOn ?? "").localeCompare(b.followUpOn ?? ""))
    : found.sort((a, b) => (b.closedOn ?? "").localeCompare(a.closedOn ?? ""));
}

export function isOpen(stage: Stage): boolean {
  return OPEN.includes(stage);
}

export function stageLabel(stage: Stage): string {
  return STAGES.find((option) => option.value === stage)!.label;
}

export function reasonLabel(reason: string | null): string | null {
  return LOST_REASON_OPTIONS.find((option) => option.value === reason)?.label ?? null;
}
