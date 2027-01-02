"use client";

import { useState } from "react";
import { wholeNumber } from "../../lib/numbers.ts";
import { postAction, useRequestId } from "../ui/api.ts";
import { BUTTON } from "../ui/button.ts";
import { rupees } from "../ui/format.ts";
import { Choice } from "./Choice.tsx";
import { DoneDialog } from "./DoneDialog.tsx";
import { FormDialog } from "./FormDialog.tsx";
import { MethodChoice, readRupees, RupeesInput, type Method } from "./MoneyFields.tsx";

/** A sale above this has to be confirmed: nothing else says whether a zero too many was typed. */
const LARGE_SALE = 10_000;

/** The oldest plan term with money due. The server puts a payment towards this one first. */
export interface Unpaid {
  plan: string;
  amount: number;
}

interface Props {
  member: { id: string; name: string };
  unpaid: Unpaid | null;
  /** Everything the member owes, over all their plan terms. */
  dueAmount: number;
  /** Something was saved, so the page behind needs its new figures. */
  onSaved: () => void;
  onClose: () => void;
}

/** Money towards what is due, in full or in part, or a sale that is not a plan. */
export function PaymentDialog({ member, unpaid, dueAmount, onSaved, onClose }: Props) {
  const [forWhat, setForWhat] = useState<"due" | "other">(unpaid ? "due" : "other");
  const [note, setNote] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<Method | null>(null);
  const requestId = useRequestId();
  const [done, setDone] = useState<{ receiptNumber: string; dueAmount: number } | null>(null);
  /** The large amount that was ticked as right. Another amount needs its own tick. */
  const [confirmed, setConfirmed] = useState<number | null>(null);
  const rupeesPaid = wholeNumber(amount) ?? 0;
  const large = forWhat === "other" && rupeesPaid > LARGE_SALE;
  const max = forWhat === "due" && unpaid ? unpaid.amount : null;
  const later = unpaid ? dueAmount - unpaid.amount : 0;

  async function take() {
    if (forWhat === "other" && !note.trim()) throw new Error("Say what the payment is for.");
    if (readRupees(amount, "Amount") < 1) throw new Error("Enter the amount.");
    if (max !== null && rupeesPaid > max) throw new Error(`Only ${rupees(max)} is due on this plan.`);
    if (large && confirmed !== rupeesPaid) throw new Error(`Tick the box to confirm ${rupees(rupeesPaid)}.`);
    if (!method) throw new Error("Choose how it was paid.");
    setDone(
      await postAction("payment", {
        requestId,
        memberId: member.id,
        amount: rupeesPaid,
        method,
        ...(forWhat === "other" ? { other: true, note } : {}),
      }),
    );
    onSaved();
  }

  if (done) {
    return (
      <DoneDialog title={`${rupees(rupeesPaid)} received`} receiptNumber={done.receiptNumber} onClose={onClose}>
        <p>{done.dueAmount > 0 ? `${rupees(done.dueAmount)} is still due from ${member.name}.` : `${member.name} owes nothing.`}</p>
      </DoneDialog>
    );
  }

  return (
    <FormDialog title={`Take a payment from ${member.name}`} submitLabel="Record payment" onSubmit={take} onClose={onClose}>
      {unpaid ? (
        <Choice
          label="For"
          options={[
            { value: "due", label: unpaid.plan, note: `${rupees(unpaid.amount)} due` },
            { value: "other", label: "Something else" },
          ]}
          value={forWhat}
          onChange={setForWhat}
        />
      ) : (
        <p className="gym-note">No plan money is due, so this is for something else, such as a locker.</p>
      )}
      {forWhat === "other" ? (
        <label className="gym-field">
          <span className="gym-label">What is it for?</span>
          <input
            className="gym-input"
            maxLength={120}
            placeholder="Locker, personal training session"
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
      ) : null}
      {max !== null && unpaid ? (
        <p className="gym-note">
          One payment can be up to {rupees(max)}, which is what is due on {unpaid.plan}.
          {later > 0 ? ` ${rupees(later)} more is due on the next plan: take that as a second payment.` : ""}
        </p>
      ) : null}
      <RupeesInput label="Amount, in rupees" value={amount} onChange={setAmount} />
      {max !== null ? (
        <div className="gym-row">
          <button type="button" className={BUTTON} onClick={() => setAmount(String(max))}>
            All of it, {rupees(max)}
          </button>
          {rupeesPaid > 0 && rupeesPaid <= max ? (
            <span className="gym-note">{dueAmount > rupeesPaid ? `${rupees(dueAmount - rupeesPaid)} will stay due.` : "Nothing will stay due."}</span>
          ) : null}
        </div>
      ) : null}
      {large ? (
        <label className="gym-check">
          <input
            type="checkbox"
            checked={confirmed === rupeesPaid}
            onChange={(event) => setConfirmed(event.target.checked ? rupeesPaid : null)}
          />
          <span>Yes, {rupees(rupeesPaid)} is right</span>
        </label>
      ) : null}
      <MethodChoice value={method} onChange={setMethod} />
    </FormDialog>
  );
}
