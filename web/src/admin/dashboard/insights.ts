import type { Filters } from "../../server/filters.ts";
import type { Owed, busyHours, endingWorth, renewalByTrainer, revenueBySource } from "../../server/reports.ts";
import { count, percent } from "../ui/format.ts";
import { hourText, money, sourceLabel } from "./labels.ts";
import type { DashboardLinks, ListLink } from "./links.ts";
import type { Scope } from "./scope.ts";

// Sentences that say what the tiles and charts do not show at a glance. What each one counts, and how
// many records it needs before it may be shown, is in docs/metric-definitions.md under "Insights".
// They say what the numbers are, never why, and give no advice.

const PAYING_MEMBERS_NEEDED = 10;
const ENDED_PLANS_NEEDED = 20;
const CHECK_INS_NEEDED = 200;
const HOURS_IN_USE_NEEDED = 6;
const QUIET_HOURS = 3;

export interface Insight {
  text: string;
  scope: Scope;
  link?: ListLink;
}

type Rows<Report extends (...args: never[]) => Promise<unknown>> = Awaited<ReturnType<Report>>;

/** The numbers insights are built from. Anything that failed to load, or this role may not see, is left out. */
export interface InsightNumbers {
  /** `worth` is money: only for roles that may see it. */
  notVisiting?: { days: number; memberIds: string[]; worth?: number };
  ending?: Rows<typeof endingWorth>;
  moneyDue?: Owed;
  oldMoneyDue?: Owed;
  sources?: Rows<typeof revenueBySource>;
  trainers?: Rows<typeof renewalByTrainer>;
  hours?: Rows<typeof busyHours>;
}

/** The insights that pass their own sample rule, in the order of the definitions. */
export function insightsFrom(numbers: InsightNumbers, filters: Filters, links: DashboardLinks): Insight[] {
  return [
    payingButNotComing(numbers, links),
    endingSoon(numbers, links),
    oldMoney(numbers, links),
    filters.source ? undefined : revenuePerMember(numbers),
    filters.trainer ? undefined : renewals(numbers, links),
    quietestHours(numbers),
  ].filter((insight) => insight !== undefined);
}

function payingButNotComing({ notVisiting }: InsightNumbers, links: DashboardLinks): Insight | undefined {
  if (!notVisiting || notVisiting.memberIds.length === 0) return undefined;
  const { days, memberIds, worth } = notVisiting;
  const one = memberIds.length === 1;
  const who = `${memberCount(memberIds.length)} with a plan ${one ? "has" : "have"} not checked in for ${days} days.`;
  return {
    scope: "today",
    text: worth === undefined ? who : `${who} Their ${one ? "plan is" : "plans are"} worth ${money(worth)}.`,
    link: links.notVisiting(memberIds),
  };
}

function endingSoon({ ending }: InsightNumbers, links: DashboardLinks): Insight | undefined {
  if (!ending || ending.members === 0) return undefined;
  const { members, worth } = ending;
  return {
    scope: "today",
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
    scope: "today",
    text: `${money(amount)} of the ${money(moneyDue.amount)} due (${percent(amount, moneyDue.amount)}) is on plans sold more than 30 days ago, from ${memberCount(members)}.`,
    link: links.moneyDue(),
  };
}

function revenuePerMember({ sources = [] }: InsightNumbers): Insight | undefined {
  const ranked = sources
    .flatMap(({ source, amount, members }) =>
      source && members >= PAYING_MEMBERS_NEEDED ? [{ source, amount, members, each: Math.round(amount / members) }] : [],
    )
    .sort((a, b) => b.each - a.each);
  const [highest, lowest] = [ranked[0], ranked.at(-1)];
  // One source, or several with the same amount: there is no highest and lowest to name.
  if (!highest || !lowest || highest.each === lowest.each) return undefined;
  const named = ({ source, each, amount, members }: typeof highest) =>
    `${sourceLabel(source)}, ${money(each)} (${money(amount)} from ${memberCount(members)})`;
  return {
    scope: "revenue",
    text: `Among lead sources with ${PAYING_MEMBERS_NEEDED} or more paying members in this period, revenue for each paying member is highest for ${named(highest)}, and lowest for ${named(lowest)}.`,
  };
}

function renewals({ trainers = [] }: InsightNumbers, links: DashboardLinks): Insight | undefined {
  const ranked = trainers
    .filter(({ ended }) => ended >= ENDED_PLANS_NEEDED)
    .sort((a, b) => b.renewed / b.ended - a.renewed / a.ended);
  if (ranked.length < 2) return undefined;
  const rates = ranked.map(({ trainer, ended, renewed }) => `${trainer} ${count(renewed)} of ${count(ended)} (${percent(renewed, ended)})`);
  return {
    scope: "members",
    text: `Plans renewed, by trainer with ${ENDED_PLANS_NEEDED} or more ended plans: ${rates.join(", ")}.`,
    link: links.ended(),
  };
}

function quietestHours({ hours = [] }: InsightNumbers): Insight | undefined {
  const byHour = new Array<number>(24).fill(0);
  for (const { hour, visits } of hours) byHour[hour] += visits;
  const total = sum(byHour);
  if (total < CHECK_INS_NEEDED) return undefined;

  // The gym has no opening hours on record. In use: from the first to the last hour with 1% of the check-ins.
  const inUse = (visits: number) => visits * 100 >= total;
  const first = byHour.findIndex(inUse);
  const last = byHour.findLastIndex(inUse);
  if (last - first + 1 < HOURS_IN_USE_NEEDED) return undefined;

  const visitsFrom = (start: number) => sum(byHour.slice(start, start + QUIET_HOURS));
  let quietest = first;
  for (let start = first + 1; start + QUIET_HOURS - 1 <= last; start++) {
    if (visitsFrom(start) < visitsFrom(quietest)) quietest = start;
  }
  const visits = visitsFrom(quietest);
  return {
    scope: "members",
    text: `Between ${hourText(first)} and ${hourText(last + 1)}, the quietest three hours in a row are ${hourText(quietest)} to ${hourText(quietest + QUIET_HOURS)}, with ${count(visits)} of ${count(total)} check-ins (${percent(visits, total)}), all days of the week together.`,
  };
}

/** "1 member", "1,250 members" */
function memberCount(members: number): string {
  return `${count(members)} ${members === 1 ? "member" : "members"}`;
}

function sum(numbers: number[]): number {
  return numbers.reduce((total, number) => total + number, 0);
}
