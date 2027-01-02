"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { DoneDialog } from "../members/DoneDialog.tsx";
import { FormDialog } from "../members/FormDialog.tsx";
import { postAction, useRequestId } from "../ui/api.ts";
import { BUTTON } from "../ui/button.ts";
import { rupees } from "../ui/format.ts";
import { endPlanChoice } from "./endPlanChoice.ts";

interface Props {
  paymentId: string;
  receiptNumber: string;
  amount: number;
  method: string;
  memberName: string;
  /** The plan this paid for, unless it was already ended by a refund. Null for other sales. */
  plan: string | null;
  /** The plan's last day has passed. */
  planOver: boolean;
  /** What the member's other payments on that plan add up to. */
  otherPaid: number;
}

/** Gives a payment back in full, after saying what that changes. */
export function RefundButton({ paymentId, receiptNumber, amount, method, memberName, plan, planOver, otherPaid }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const choice = plan ? endPlanChoice(plan, amount, planOver) : null;
  const [endPlan, setEndPlan] = useState(choice?.tickedAtFirst ?? false);
  const requestId = useRequestId();
  const othersNote =
    otherPaid > 0
      ? `The other ${rupees(otherPaid)} that ${memberName} paid on this plan stays with the gym. To give that back too, refund those receipts as well.`
      : `${memberName} has no other payments on this plan.`;
  const [refunded, setRefunded] = useState<string | null>(null);

  async function refund() {
    const result = await postAction<{ receiptNumber: string }>("refund", { requestId, paymentId, endPlan });
    setRefunded(result.receiptNumber);
  }

  // Only now: once the page knows about the refund, it takes this button and its dialog away.
  function done() {
    setOpen(false);
    router.refresh();
  }

  return (
    <>
      <button type="button" className={BUTTON} onClick={() => setOpen(true)}>
        Refund
      </button>
      {open && refunded ? (
        <DoneDialog title={`${rupees(amount)} refunded`} receiptNumber={refunded} onClose={done}>
          <p>
            The refund is recorded. Hand back {rupees(amount)} to {memberName} yourself.
          </p>
        </DoneDialog>
      ) : null}
      {open && !refunded ? (
        <FormDialog
          title={`Refund ${rupees(amount)} to ${memberName}?`}
          submitLabel={`Refund ${rupees(amount)}`}
          onSubmit={refund}
          onClose={() => setOpen(false)}
        >
          <p>
            This records that the whole payment on receipt {receiptNumber} ({method}) was given back. It gets its own receipt and comes off
            today&apos;s revenue. It cannot be undone, and no money is moved from here.
          </p>
          {choice ? (
            <>
              <label className="gym-check">
                <input type="checkbox" checked={endPlan} onChange={(event) => setEndPlan(event.target.checked)} />
                <span>{choice.label}</span>
              </label>
              <p className="gym-note">
                {choice.note(endPlan)}
                {endPlan ? ` ${othersNote}` : ""}
              </p>
            </>
          ) : null}
        </FormDialog>
      ) : null}
    </>
  );
}
