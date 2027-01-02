import type { BeforeListTableServerProps, Where } from "payload";
import { weekStart } from "../../lib/dates.ts";
import { indiaDay } from "../../lib/india.ts";
import { dayIs, loadQuickFilters, type QuickFilter } from "../members/quickFilters.ts";
import { QuickFilters } from "../members/QuickFilters.tsx";

const OPEN: Where = { stage: { in: ["new", "contacted", "trial"] } };

/** Quick filters above the leads list. A lead that joined or was lost no longer needs a follow-up. */
export async function LeadTabs(list: BeforeListTableServerProps) {
  if (!list.user) return null;
  const today = indiaDay();
  const filters: QuickFilter[] = [
    { key: "all", label: "All", conditions: [] },
    { key: "today", label: "To follow up today", conditions: [OPEN, { followUpOn: { equals: today } }] },
    { key: "overdue", label: "Overdue", conditions: [OPEN, dayIs("followUpOn", "less_than", today)] },
    { key: "trial", label: "Trial booked", conditions: [{ stage: { equals: "trial" } }] },
    { key: "new", label: "New this week", conditions: [dayIs("enquiredOn", "greater_than_equal", weekStart(today))] },
    { key: "joined", label: "Joined", conditions: [{ stage: { equals: "joined" } }] },
    { key: "lost", label: "Lost", conditions: [{ stage: { equals: "lost" } }] },
  ];
  return <QuickFilters groups={await loadQuickFilters(list, [{ name: "Show leads", filters }])} />;
}
