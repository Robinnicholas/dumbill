"use client";

import { useId } from "react";
import { METHOD_OPTIONS } from "../../collections/fields.ts";
import { wholeNumber } from "../../lib/numbers.ts";
import { BUTTON } from "../ui/button.ts";
import { rupees } from "../ui/format.ts";
import { Choice } from "./Choice.tsx";
import type { PlanChoice } from "./choices.ts";

export type Method = "cash" | "upi" | "card" | "bank";

export function MethodChoice({ value, onChange }: { value: Method | null; onChange: (method: Method) => void }) {
  return <Choice label="Paid by" options={METHOD_OPTIONS as { value: Method; label: string }[]} value={value} onChange={onChange} />;
}

const NOT_RUPEES = "Whole rupees only, such as 1500.";

/** The amount in a box. Left empty it is 0. Throws when something else than whole rupees was typed. */
export function readRupees(typed: string, label: string): number {
  if (!typed.trim()) return 0;
  const amount = wholeNumber(typed);
  if (amount === null) throw new Error(`${label}: ${NOT_RUPEES.toLowerCase()}`);
  return amount;
}

/** Keeps what was typed as it is, and says so when that is not an amount. */
export function RupeesInput({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const problem = useId();
  const wrong = value.trim() !== "" && wholeNumber(value) === null;
  return (
    <label className="gym-field">
      <span className="gym-label">{label}</span>
      <input
        className="gym-input"
        inputMode="numeric"
        autoComplete="off"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={wrong}
        aria-describedby={wrong ? problem : undefined}
      />
      {wrong ? (
        <span id={problem} className="gym-wrong">
          {NOT_RUPEES}
        </span>
      ) : null}
    </label>
  );
}

/** A plan being sold: the boxes as they are filled in. */
export interface Sale {
  planId: string | null;
  discount: string;
  paid: string;
  method: Method | null;
}

export const EMPTY_SALE: Sale = { planId: null, discount: "", paid: "", method: null };

/** Turns the boxes into what the join and renew endpoints expect, or says what is missing. */
export function readSale(sale: Sale, plans: PlanChoice[]) {
  const plan = plans.find((choice) => choice.id === sale.planId);
  if (!plan) throw new Error("Choose a plan.");
  const discount = readRupees(sale.discount, "Discount");
  if (discount > plan.price) throw new Error(`The discount cannot be more than the plan's price, ${rupees(plan.price)}.`);
  if (!sale.paid.trim()) throw new Error("Enter what was paid now. Enter 0 if nothing was.");
  const paid = readRupees(sale.paid, "Paid now");
  if (paid > plan.price - discount) throw new Error(`Only ${rupees(plan.price - discount)} is to be paid.`);
  if (paid > 0 && !sale.method) throw new Error("Choose how it was paid.");
  return { planId: plan.id, discount, paid, ...(paid > 0 ? { method: sale.method } : {}) };
}

/** What the plan being sold still costs after this payment. */
export function StaysDue({ plans, sale }: { plans: PlanChoice[]; sale: Sale }) {
  const plan = plans.find((choice) => choice.id === sale.planId);
  const discount = sale.discount.trim() ? wholeNumber(sale.discount) : 0;
  const paid = wholeNumber(sale.paid);
  const left = plan && discount !== null && paid !== null ? plan.price - discount - paid : 0;
  return left > 0 ? <p className="gym-note">{rupees(left)} stays due on this plan.</p> : null;
}

/** Plan, discount, what is paid now and how. Part payments and paying nothing yet are both fine. */
export function SaleFields({ plans, sale, onChange }: { plans: PlanChoice[]; sale: Sale; onChange: (sale: Sale) => void }) {
  const plan = plans.find((choice) => choice.id === sale.planId);
  const toPay = plan ? Math.max(0, plan.price - (wholeNumber(sale.discount) ?? 0)) : 0;

  return (
    <>
      <Choice
        label="Plan"
        options={plans.map(({ id, name, price }) => ({ value: id, label: name, note: rupees(price) }))}
        value={sale.planId}
        onChange={(planId) => onChange({ ...sale, planId })}
      />
      <div className="gym-form__pair">
        <RupeesInput label="Discount, in rupees" value={sale.discount} onChange={(discount) => onChange({ ...sale, discount })} />
        <RupeesInput label="Paid now, in rupees" value={sale.paid} onChange={(paid) => onChange({ ...sale, paid })} />
      </div>
      {plan ? (
        <div className="gym-row">
          <button type="button" className={BUTTON} onClick={() => onChange({ ...sale, paid: String(toPay) })}>
            Paid in full, {rupees(toPay)}
          </button>
          <button type="button" className={BUTTON} onClick={() => onChange({ ...sale, paid: "0" })}>
            Nothing yet
          </button>
        </div>
      ) : null}
      {(wholeNumber(sale.paid) ?? 0) > 0 ? <MethodChoice value={sale.method} onChange={(method) => onChange({ ...sale, method })} /> : null}
      <StaysDue plans={plans} sale={sale} />
    </>
  );
}
