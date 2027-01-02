"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { cleanPhone, formatPhone } from "../../lib/actions.ts";
import { WEEK, weekdayName } from "../../lib/dates.ts";
import type { Weekday } from "../../lib/types.ts";
import { postAction, useRequestId } from "../ui/api.ts";
import { Choice } from "./Choice.tsx";
import type { PlanChoice, TrainerChoice } from "./choices.ts";
import { DoneDialog } from "./DoneDialog.tsx";
import { FormDialog } from "./FormDialog.tsx";
import { EMPTY_SALE, readSale, SaleFields, StaysDue } from "./MoneyFields.tsx";

interface Props {
  plans: PlanChoice[];
  trainers: TrainerChoice[];
  /** The enquiry this member came from. Joining closes it. */
  lead?: { id: string; name: string; phone: string };
  onClose(): void;
}

/** A new member in one step: the person, their plan and what they pay today. */
export function JoinDialog({ plans, trainers, lead, onClose }: Props) {
  const router = useRouter();
  const [name, setName] = useState(lead?.name ?? "");
  const [phone, setPhone] = useState(lead ? formatPhone(lead.phone) : "");
  const [trainerId, setTrainerId] = useState<string | null>(trainers.length === 1 ? trainers[0].id : null);
  const [days, setDays] = useState<Weekday[]>([]);
  const [under18, setUnder18] = useState(false);
  const [agreed, setAgreed] = useState<"yes" | "no" | null>(null);
  const [sale, setSale] = useState(EMPTY_SALE);
  const requestId = useRequestId();
  const [joined, setJoined] = useState<{ memberId: string; receiptNumber: string | null } | null>(null);

  async function join() {
    if (!name.trim()) throw new Error("Enter their name.");
    if (!cleanPhone(phone)) throw new Error("Enter a 10-digit mobile number.");
    const money = readSale(sale, plans);
    if (days.length === 0) throw new Error("Pick at least one training day.");
    if (!trainerId) throw new Error("Choose a trainer.");
    if (!agreed) throw new Error("Ask whether WhatsApp messages are fine, then choose yes or no.");
    const result = await postAction<{ memberId: string; receiptNumber: string | null }>("join", {
      requestId,
      name,
      phone,
      trainerId,
      trainingDays: days,
      under18,
      messagesOk: agreed === "yes",
      leadId: lead?.id,
      ...money,
    });
    setJoined(result);
    router.refresh();
  }

  if (joined) {
    return (
      <DoneDialog title={`${name.trim()} is a member`} receiptNumber={joined.receiptNumber} onClose={onClose}>
        <StaysDue plans={plans} sale={sale} />
        <p>
          <a href={`/admin/collections/members/${joined.memberId}`}>Open the member page</a>
        </p>
      </DoneDialog>
    );
  }

  return (
    <FormDialog title={lead ? `Make ${lead.name} a member` : "New member"} submitLabel="Add member" onSubmit={join} onClose={onClose}>
      <div className="gym-form__pair">
        <label className="gym-field">
          <span className="gym-label">Name</span>
          <input className="gym-input" autoComplete="off" value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="gym-field">
          <span className="gym-label">Mobile number</span>
          <input className="gym-input" type="tel" autoComplete="off" value={phone} onChange={(event) => setPhone(event.target.value)} />
        </label>
      </div>

      <SaleFields plans={plans} sale={sale} onChange={setSale} />

      <div className="gym-field" role="group" aria-label="Training days">
        <span className="gym-label">Which days will they train?</span>
        <div className="gym-chips">
          {WEEK.map((day) => (
            <button
              key={day}
              type="button"
              className="gym-chip gym-chip--day"
              aria-pressed={days.includes(day)}
              onClick={() => setDays(days.includes(day) ? days.filter((other) => other !== day) : [...days, day])}
            >
              {weekdayName(day)}
            </button>
          ))}
        </div>
        <p className="gym-note">A follow-up starts only when one of these days is missed.</p>
      </div>

      <Choice
        label="Trainer"
        options={trainers.map((trainer) => ({ value: trainer.id, label: trainer.name }))}
        value={trainerId}
        onChange={setTrainerId}
      />

      <label className="gym-check">
        <input type="checkbox" checked={under18} onChange={(event) => setUnder18(event.target.checked)} />
        <span>
          Under 18 <span className="gym-note">No absence follow-ups, streaks or body measurements.</span>
        </span>
      </label>

      <Choice
        label={under18 ? "Does a parent or guardian agree to WhatsApp messages?" : "Do they agree to WhatsApp messages?"}
        options={[
          { value: "yes", label: "Yes, agreed" },
          { value: "no", label: "No" },
        ]}
        value={agreed}
        onChange={setAgreed}
      />
    </FormDialog>
  );
}
