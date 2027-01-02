import type { BeforeListTableServerProps, Where } from "payload";
import { mergeListSearchAndWhere } from "payload/shared";
import { hasRole, MONEY_ROLES } from "../../access/gym.ts";
import { METHOD_OPTIONS } from "../../collections/fields.ts";
import { weekStart } from "../../lib/dates.ts";
import { indiaDay, indiaDayStart } from "../../lib/india.ts";
import type { Day } from "../../lib/types.ts";
import { listQuery, loadQuickFilters, type QuickFilterGroup } from "../members/quickFilters.ts";
import { QuickFilters } from "../members/QuickFilters.tsx";
import { rupees } from "../ui/format.ts";
import "./payments.css";

/** Paid on or after this day in India. */
function since(day: Day): Where[] {
  return [{ paidAt: { greater_than_equal: indiaDayStart(day).toISOString() } }];
}

/** Quick filters above the payments list. Period, method and refunds can be combined: today's cash, for example. */
export async function PaymentTabs(list: BeforeListTableServerProps) {
  const { user } = list;
  if (!user) return null;
  const today = indiaDay();
  const groups: QuickFilterGroup[] = [
    {
      name: "Period",
      filters: [
        { key: "all", label: "All", conditions: [] },
        { key: "today", label: "Today", conditions: since(today) },
        { key: "week", label: "This week", conditions: since(weekStart(today)) },
        { key: "month", label: "This month", conditions: since(`${today.slice(0, 8)}01`) },
      ],
    },
    {
      name: "Payment method",
      filters: METHOD_OPTIONS.map(({ label, value }) => ({ key: value, label, conditions: [{ method: { equals: value } }] })),
    },
    // As text, for the same reason as the members list: Payload drops a filter whose value is the number 0.
    { name: "Refunds", filters: [{ key: "refunds", label: "Refunds", conditions: [{ amount: { less_than: "0" } }] }] },
  ];
  const [shown, total] = await Promise.all([
    loadQuickFilters(list, groups),
    hasRole(user, MONEY_ROLES) ? totalOf(list) : null,
  ]);

  return (
    <QuickFilters groups={shown}>
      {total === null ? null : (
        <p className="gym-note gym-payments__total">
          <strong>{total < 0 ? `−${rupees(-total)}` : rupees(total)}</strong> in this list, refunds taken off
        </p>
      )}
    </QuickFilters>
  );
}

/** The sum of every payment the list shows, over all its pages. Only for roles that may see revenue. */
async function totalOf(list: BeforeListTableServerProps): Promise<number> {
  const { collectionConfig, payload, user } = list;
  const { docs } = await payload.find({
    collection: "payments",
    where: mergeListSearchAndWhere({ collectionConfig, ...listQuery(list) }),
    select: { amount: true },
    depth: 0,
    pagination: false,
    overrideAccess: false,
    user,
  });
  return docs.reduce((sum, { amount }) => sum + amount, 0);
}
