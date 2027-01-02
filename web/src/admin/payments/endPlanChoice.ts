import { rupees } from "../ui/format.ts";

/**
 * The tick box in the refund dialog, and what follows from it. Once the plan's last day has passed (`over`) there is
 * nothing left to end, but money given back would be owed again, so there it starts ticked.
 */
export function endPlanChoice(plan: string, amount: number, over: boolean) {
  const ended = over
    ? `The ${plan} plan is over and keeps its dates. Anything still unpaid on it is dropped too, and this payment cannot be entered again for it. A later plan stays as it is.`
    : "The plan has no days left after today, and nothing more is due on it. A later plan that nobody has paid for ends with it.";
  return {
    label: over ? "Nothing more is due on this plan" : `End the ${plan} plan too`,
    tickedAtFirst: over,
    note: (ticked: boolean) => (ticked ? ended : `The ${plan} plan stays as it is, and ${rupees(amount)} becomes due on it again.`),
  };
}
