import { DESK_ROLES, type Role } from "../../access/gym.ts";
import { addDays } from "../../lib/dates.ts";
import { indiaDayStart } from "../../lib/india.ts";
import type { Day } from "../../lib/types.ts";
import type { Filters, Method, Source } from "../../server/filters.ts";
import { listLink } from "../ui/links.ts";

// Where each number and chart segment leads: the list of records behind it, with the same filters.
// Payload's filters cannot express every definition. Where the list would show something else,
// there is no link, or the link says what it opens.
// Only the list of leads can be filtered by lead source: no other list knows which lead became the
// member. So with that filter chosen, no function here gives a link but `leads`, and `notVisiting`, which names its members.
// None of them sets a sort order: Payload would keep it as the reader's own choice for that list.

// The trainer or plan of the member or plan term that a payment, plan term or check-in points at.
// Each is also declared as a column on those collections (reachThrough in src/collections/fields.ts),
// which is what lets Payload's filter panel show a condition on it.
const MEMBER_TRAINER = "member.trainer";
const MEMBER_PLAN = "member.plan";
const TERM_PLAN = "membership.plan";

const MOST_BY_NAME = 100;

type Conditions = NonNullable<Parameters<typeof listLink>[1]>;
type Period = { from: Day; to: Day };

export interface ListLink {
  href: string;
  /** What the list shows, in words. */
  opens: string;
}

function within(field: string, { from, to }: Period): Conditions {
  return [
    [field, "greater_than_equal", from],
    [field, "less_than_equal", to],
  ];
}

function equals(field: string, value: string | undefined): Conditions {
  return value ? [[field, "equals", value]] : [];
}

export function dashboardLinks(filters: Filters, today: Day, role: Role) {
  // Trainers may not open payments or plan terms.
  const readsTerms = DESK_ROLES.includes(role);
  const termFilters = [...equals("plan", filters.plan), ...equals(MEMBER_TRAINER, filters.trainer)];

  function payments(period: Period, more: { kind?: string; method?: Method; plan?: string | null } = {}): string | undefined {
    if (filters.source) return undefined;
    const plan = more.plan === undefined ? filters.plan : more.plan;
    return listLink("payments", [
      ["paidAt", "greater_than_equal", indiaDayStart(period.from).toISOString()],
      ["paidAt", "less_than", indiaDayStart(addDays(period.to, 1)).toISOString()],
      ...equals("kind", more.kind),
      ...equals("method", more.method ?? filters.method),
      ...(plan === null ? ([["membership", "exists", false]] satisfies Conditions) : equals(TERM_PLAN, plan)),
      ...equals(MEMBER_TRAINER, filters.trainer),
    ]);
  }

  function leads(more: Conditions = [], source: Source | undefined = filters.source): string {
    return listLink("leads", [...within("enquiredOn", filters), ...equals("source", source), ...more]);
  }

  /** Members joined in these days. With a plan filter it has to be the plan they joined on, which only the plan term knows. */
  function joined(period: Period): string | undefined {
    if (filters.source) return undefined;
    if (!filters.plan) {
      return listLink("members", [...within("joinedOn", period), ...equals("trainer", filters.trainer)]);
    }
    if (!readsTerms) return undefined;
    return listLink("memberships", [["kind", "equals", "new"], ...within("startsOn", period), ...termFilters]);
  }

  /** Members whose last plan ended in these days, before today. */
  function lapsed(period: Period): string | undefined {
    if (filters.source) return undefined;
    const to = period.to < today ? period.to : addDays(today, -1);
    if (period.from > to) return undefined;
    return listLink("members", [
      ...within("planEndsOn", { from: period.from, to }),
      ...equals("plan", filters.plan),
      ...equals("trainer", filters.trainer),
    ]);
  }

  function active(): ListLink | undefined {
    if (filters.source) return undefined;
    const day = filters.to;
    if (day === today && !filters.plan) {
      return {
        href: listLink("members", [["planEndsOn", "greater_than_equal", day], ...equals("trainer", filters.trainer)]),
        opens: "members whose plan has not ended",
      };
    }
    if (!readsTerms) return undefined;
    return {
      href: listLink("memberships", [["startsOn", "less_than_equal", day], ["endsOn", "greater_than_equal", day], ...termFilters]),
      opens: "plans that were running on the last day of the period",
    };
  }

  function ended(): ListLink | undefined {
    if (filters.source || !readsTerms) return undefined;
    const to = filters.to < today ? filters.to : today;
    return {
      href: listLink("memberships", [...within("endsOn", { from: filters.from, to }), ["cancelledOn", "exists", false], ...termFilters]),
      opens: "plans that ended in this period, renewed or not",
    };
  }

  /** Money due is worked out per plan term, so with a plan filter no list shows the same rows. */
  function moneyDue(): ListLink | undefined {
    if (filters.source || filters.plan) return undefined;
    return {
      href: listLink("members", [["dueAmount", "greater_than", 0], ...equals("trainer", filters.trainer)]),
      opens: "members with money due",
    };
  }

  function endingIn(days: number): ListLink | undefined {
    if (filters.source) return undefined;
    return {
      href: listLink("members", [
        ...within("planEndsOn", { from: today, to: addDays(today, days) }),
        ...equals("plan", filters.plan),
        ...equals("trainer", filters.trainer),
      ]),
      opens: `members whose plan ends in the next ${days} days`,
    };
  }

  /**
   * The members who pay but do not come, by name: no filter of the list knows about pauses and joining days.
   * With more of them the address would grow too long for the server.
   */
  function notVisiting(memberIds: string[]): ListLink | undefined {
    if (memberIds.length === 0 || memberIds.length > MOST_BY_NAME) return undefined;
    return { href: listLink("members", [["id", "in", [...memberIds].sort().join(",")]]), opens: "these members" };
  }

  function checkIns(): string | undefined {
    if (filters.source) return undefined;
    return listLink("attendance", [
      ...within("day", filters),
      ...equals(MEMBER_PLAN, filters.plan),
      ...equals(MEMBER_TRAINER, filters.trainer),
    ]);
  }

  return { payments, leads, joined, lapsed, active, ended, moneyDue, endingIn, notVisiting, checkIns };
}

export type DashboardLinks = ReturnType<typeof dashboardLinks>;
