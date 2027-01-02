"use client";

import { useState } from "react";
import { addDays, addMonths } from "../../lib/dates.ts";
import type { Day } from "../../lib/types.ts";
import { postAction, useRequestId } from "../ui/api.ts";
import { longDay } from "../ui/format.ts";
import type { PlanChoice } from "./choices.ts";
import { DoneDialog } from "./DoneDialog.tsx";
import { FormDialog } from "./FormDialog.tsx";
import { EMPTY_SALE, readSale, SaleFields, StaysDue } from "./MoneyFields.tsx";

interface Props {
  member: { id: string; name: string };
  plans: PlanChoice[];
  today: Day;
  planEndsOn: Day | null;
  /** Something was saved, so the page behind needs its new figures. */
  onSaved: () => void;
  onClose: () => void;
}

/** The same or another plan, starting when the current one ends. */
export function RenewDialog({ member, plans, today, planEndsOn, onSaved, onClose }: Props) {
  const [sale, setSale] = useState(EMPTY_SALE);
  const requestId = useRequestId();
  const [done, setDone] = useState<{ endsOn: Day; receiptNumber: string | null } | null>(null);
  const plan = plans.find((choice) => choice.id === sale.planId);
  const running = planEndsOn !== null && planEndsOn >= today;

  async function renew() {
    setDone(await postAction("renew", { requestId, memberId: member.id, ...readSale(sale, plans) }));
    onSaved();
  }

  if (done) {
    return (
      <DoneDialog title="Plan renewed" receiptNumber={done.receiptNumber} onClose={onClose}>
        <p>
          {member.name}&apos;s plan now ends on {longDay(done.endsOn)}.
        </p>
        <StaysDue plans={plans} sale={sale} />
      </DoneDialog>
    );
  }

  return (
    <FormDialog title={`Renew ${member.name}'s plan`} submitLabel="Renew" onSubmit={renew} onClose={onClose}>
      <SaleFields plans={plans} sale={sale} onChange={setSale} />
      {plan ? (
        <p className="gym-note">
          Runs from {longDay(running ? addDays(planEndsOn, 1) : today)} to {longDay(addMonths(running ? planEndsOn : today, plan.months))}.
        </p>
      ) : null}
    </FormDialog>
  );
}
