import type { Where } from "payload";
import { LOST_REASON_OPTIONS, SOURCE_OPTIONS, STAGE_OPTIONS } from "../../collections/fields.ts";
import { addDays } from "../../lib/dates.ts";
import type { Day } from "../../lib/types.ts";
import { isUuid } from "../../lib/uuid.ts";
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
  goal: string | null;
  enquiredOn: Day | null;
  followUpOn: Day | null;
  trialOn: Day | null;
  closedOn: Day | null;
  lostReason: string | null;
  owner: string | null;
  memberId: string | null;
}

/** The board's filters, kept in the URL: ?source=walk-in&owner=<staff id, or none>&q=<name or phone> */
export interface BoardFilters {
  source: string;
  owner: string;
  q: string;
}

export const NO_FILTERS: BoardFilters = { source: "", owner: "", q: "" };
export const NO_OWNER = "none";

export function readFilters(params: Record<string, string | string[] | undefined>): BoardFilters {
  const one = (name: string) => (typeof params[name] === "string" ? params[name].trim() : "");
  const source = one("source");
  const owner = one("owner");
  return {
    source: SOURCE_OPTIONS.some((option) => option.value === source) ? source : "",
    owner: owner === NO_OWNER || isUuid(owner) ? owner : "",
    q: one("q").slice(0, 80),
  };
}

export function boardLink(filters: BoardFilters): string {
  const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
  return `/admin/lead-board${query.size > 0 ? `?${query}` : ""}`;
}

/** Every open lead, and those who joined or were lost recently. */
export function boardQuery({ source, owner, q }: BoardFilters, today: Day): Where {
  const and: Where[] = [{ or: [{ stage: { in: OPEN } }, { closedOn: { greater_than_equal: addDays(today, -CLOSED_DAYS) } }] }];
  if (source) and.push({ source: { equals: source } });
  if (owner) and.push({ owner: owner === NO_OWNER ? { exists: false } : { equals: owner } });
  if (q) {
    // Phones are stored as ten digits, however they are typed here.
    const digits = q.replace(/\D/g, "").slice(-10);
    const byPhone = digits && !/\p{L}/u.test(q);
    and.push({ or: [{ name: { like: q } }, ...(byPhone ? [{ phone: { contains: digits } }] : [])] });
  }
  return { and };
}

/** All leads of a stage in Payload's list, with the same filters as the board. */
export function fullList(stage: Stage, { source, owner, q }: BoardFilters): string {
  return listLink(
    "leads",
    [
      ["stage", "equals", stage],
      ...(source ? ([["source", "equals", source]] as [string, string, string][]) : []),
      ...(owner ? ([owner === NO_OWNER ? ["owner", "exists", false] : ["owner", "equals", owner]] as [string, string, string | boolean][]) : []),
    ],
    q ? { search: q } : {},
  );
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
