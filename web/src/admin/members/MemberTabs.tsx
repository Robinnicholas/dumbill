import type { BeforeListTableServerProps } from "payload";
import { DESK_ROLES, gymIdOf, hasRole } from "../../access/gym.ts";
import { addDays } from "../../lib/dates.ts";
import { loadGymToday } from "../data.ts";
import { loadJoinChoices } from "./choices.ts";
import { NewMember } from "./NewMember.tsx";
import { dayIs, loadQuickFilters, type QuickFilter } from "./quickFilters.ts";
import { QuickFilters } from "./QuickFilters.tsx";

const ABSENCE = ["missed", "week", "call", "manager"];
/** Matches nobody, for a day when nobody is slipping. */
const NO_ONE = "00000000-0000-0000-0000-000000000000";

/** Quick filters above the members list, and the button that adds a member. */
export async function MemberTabs(list: BeforeListTableServerProps) {
  const { payload, user } = list;
  if (!user) return null;
  const { today, items } = await loadGymToday(payload, gymIdOf(user), true);
  const slipping = items.filter((item) => ABSENCE.includes(item.kind)).map((item) => item.subject.id);
  const desk = hasRole(user, DESK_ROLES);

  const filters: QuickFilter[] = [
    { key: "all", label: "All", conditions: [] },
    {
      key: "ending",
      label: "Ending in 7 days",
      conditions: [dayIs("planEndsOn", "greater_than_equal", today), dayIs("planEndsOn", "less_than_equal", addDays(today, 7))],
    },
    // As text, like in a URL: Payload's filter panel takes the number 0 for "no value" and drops the filter.
    ...(desk ? [{ key: "due", label: "Money due", conditions: [{ dueAmount: { greater_than: "0" } }] }] : []),
    { key: "lapsed", label: "Lapsed", conditions: [dayIs("planEndsOn", "less_than", today)] },
    {
      key: "slipping",
      label: "Slipping",
      // Sorted, so the same people always give the same address.
      conditions: [{ id: { in: slipping.sort().join(",") || NO_ONE } }],
      changing: true,
    },
  ];
  const [groups, choices] = await Promise.all([
    loadQuickFilters(list, [{ name: "Show members", filters }]),
    desk ? loadJoinChoices(payload, user) : null,
  ]);

  return <QuickFilters groups={groups}>{choices ? <NewMember {...choices} /> : null}</QuickFilters>;
}
