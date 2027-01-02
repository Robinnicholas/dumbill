import { Link } from "@payloadcms/ui";
import type { BeforeListTableServerProps, Where } from "payload";
import { indiaDay } from "../../lib/india.ts";
import { dayIs, loadQuickFilters, type QuickFilter } from "../members/quickFilters.ts";
import { QuickFilters } from "../members/QuickFilters.tsx";
import { BUTTON } from "../ui/button.ts";

const OPEN: Where = { stage: { in: ["new", "contacted", "trial"] } };

/** Quick filters above the leads list. A lead that joined or was lost no longer needs a follow-up. */
export async function LeadTabs(list: BeforeListTableServerProps) {
  if (!list.user) return null;
  const today = indiaDay();
  const filters: QuickFilter[] = [
    { key: "all", label: "All", conditions: [] },
    { key: "due", label: "To follow up", conditions: [OPEN, dayIs("followUpOn", "less_than_equal", today)] },
    { key: "trial", label: "Trial booked", conditions: [{ stage: { equals: "trial" } }] },
    { key: "joined", label: "Joined", conditions: [{ stage: { equals: "joined" } }] },
    { key: "lost", label: "Lost", conditions: [{ stage: { equals: "lost" } }] },
  ];
  return (
    <QuickFilters groups={await loadQuickFilters(list, [{ name: "Show leads", filters }])}>
      <Link className={BUTTON} href="/admin/lead-board">
        Show as a board
      </Link>
    </QuickFilters>
  );
}
