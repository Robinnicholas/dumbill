import type { Owed, endingWorth } from "../../server/reports.ts";
import { count, percent } from "../ui/format.ts";
import { money } from "./labels.ts";
import type { DashboardLinks, ListLink } from "./links.ts";

// Sentences about today that the tiles do not show. What each one counts is in docs/metric-definitions.md
// under "Insights". They say what the numbers are, never why, and give no advice.

export interface Insight {
  text: string;
  link?: ListLink;
}

/** The numbers insights are built from. Anything that failed to load, or this role may not see, is left out. */
export interface InsightNumbers {
  /** `worth` is money: only for roles that may see it. */
  notVisiting?: { days: number; memberIds: string[]; worth?: number };
  ending?: Awaited<ReturnType<typeof endingWorth>>;
  moneyDue?: Owed;
  oldMoneyDue?: Owed;
}

/** The insights that have something to say, in the order of the definitions. */
export function insightsFrom(numbers: InsightNumbers, links: DashboardLinks): Insight[] {
  return [payingButNotComing(numbers, links), endingSoon(numbers, links), oldMoney(numbers, links)].filter((insight) => insight !== undefined);
}

function payingButNotComing({ notVisiting }: InsightNumbers, links: DashboardLinks): Insight | undefined {
  if (!notVisiting || notVisiting.memberIds.length === 0) return undefined;
  const { days, memberIds, worth } = notVisiting;
  const one = memberIds.length === 1;
  const who = `${memberCount(memberIds.length)} with a plan ${one ? "has" : "have"} not checked in for ${days} days.`;
  return {
    text: worth === undefined ? who : `${who} Their ${one ? "plan is" : "plans are"} worth ${money(worth)}.`,
    link: links.notVisiting(memberIds),
  };
}

function endingSoon({ ending }: InsightNumbers, links: DashboardLinks): Insight | undefined {
  if (!ending || ending.members === 0) return undefined;
  const { members, worth } = ending;
  return {
    text:
      members === 1
        ? `1 member has a plan that ends in the next 30 days. That plan is worth ${money(worth)}.`
        : `${memberCount(members)} have plans that end in the next 30 days. Those plans are worth ${money(worth)}.`,
    link: links.endingIn(30),
  };
}

function oldMoney({ moneyDue, oldMoneyDue }: InsightNumbers, links: DashboardLinks): Insight | undefined {
  if (!moneyDue || !oldMoneyDue || oldMoneyDue.amount <= 0) return undefined;
  const { amount, members } = oldMoneyDue;
  return {
    text: `${money(amount)} of the ${money(moneyDue.amount)} due (${percent(amount, moneyDue.amount)}) is on plans sold more than 30 days ago, from ${memberCount(members)}.`,
    link: links.moneyDue(),
  };
}

/** "1 member", "1,250 members" */
function memberCount(members: number): string {
  return `${count(members)} ${members === 1 ? "member" : "members"}`;
}
