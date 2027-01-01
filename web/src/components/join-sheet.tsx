"use client";

import { useState } from "react";
import { gym, planOf, rupees, type PlanId } from "@/config/gym";
import { cleanPhone, formatPhone, joinMember, whoHasPhone } from "@/lib/actions";
import { firstName } from "@/lib/attention";
import { currentState, update } from "@/lib/store";
import type { Enquiry, Weekday } from "@/lib/types";
import { toast } from "./toast";
import { button, Choice, DayPicker, input, Sheet } from "./ui";

type TrainerId = (typeof gym.trainers)[number]["id"];

export function JoinSheet({
  enquiry,
  onClose,
  onJoined,
}: {
  enquiry?: Enquiry;
  onClose: () => void;
  onJoined: (memberId: string) => void;
}) {
  const [name, setName] = useState(enquiry?.name ?? "");
  const [phone, setPhone] = useState(enquiry ? formatPhone(enquiry.phone) : "");
  const [planId, setPlanId] = useState<PlanId>(gym.plans[0].id);
  const [trainerId, setTrainerId] = useState<TrainerId>(gym.trainers[0].id);
  const [days, setDays] = useState<Weekday[]>([1, 3, 5]);
  const [paid, setPaid] = useState(String(gym.plans[0].price));
  const [under18, setUnder18] = useState(false);
  const [guardianOk, setGuardianOk] = useState(false);
  const [messagesOk, setMessagesOk] = useState(false);
  const [error, setError] = useState("");
  const price = planOf(planId).price;

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const digits = cleanPhone(phone);
    const amount = Number(paid || 0);
    if (!name.trim()) return setError("Add a name.");
    if (!digits) return setError("Check the phone number. It needs 10 digits.");
    const taken = whoHasPhone(currentState(), digits, enquiry?.id);
    if (taken) return setError(`That number is already saved for ${taken}.`);
    if (days.length === 0) return setError("Pick at least one training day.");
    if (!Number.isFinite(amount) || amount < 0 || amount > price) {
      return setError(`Paid now must be between ₹0 and ${rupees(price)}.`);
    }
    if (under18 && !guardianOk) return setError("A parent or guardian has to agree first.");

    let id = "";
    update((s) => {
      const result = joinMember(s, {
        enquiryId: enquiry?.id,
        name: name.trim(),
        phone: digits,
        planId,
        trainerId,
        trainingDays: days,
        under18,
        messagesOk: messagesOk && !under18,
        paid: amount,
      });
      id = result.id;
      return result.state;
    });
    toast(`${firstName(name.trim())} is a member`);
    onJoined(id);
  }

  return (
    <Sheet title={enquiry ? `Join ${firstName(enquiry.name)}` : "New member"} onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-semibold">
            Name
            <input className={`${input} mt-1.5 font-normal`} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
          </label>
          <label className="text-sm font-semibold">
            Phone
            <input className={`${input} mt-1.5 font-normal`} value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" inputMode="tel" autoComplete="off" />
          </label>
        </div>

        <Choice
          label="Plan"
          value={planId}
          options={gym.plans.map((p) => ({ id: p.id, name: p.name, note: rupees(p.price) }))}
          onChange={(id) => {
            setPlanId(id);
            setPaid(String(planOf(id).price));
          }}
        />

        <div>
          <p className="mb-1.5 text-sm font-semibold">Which days will they train?</p>
          <DayPicker value={days} onChange={setDays} />
          <p className="mt-1.5 text-sm text-steel">We only follow up when one of these days is missed.</p>
        </div>

        <Choice label="Trainer" value={trainerId} options={gym.trainers} onChange={setTrainerId} />

        <label className="block text-sm font-semibold">
          Paid now, in rupees
          <input className={`${input} mt-1.5 font-normal`} value={paid} onChange={(e) => setPaid(e.target.value.replace(/[^\d]/g, ""))} inputMode="numeric" />
        </label>

        <div className="space-y-3 border-t border-line pt-4 text-[15px]">
          {under18 ? null : (
            <Check checked={messagesOk} onChange={setMessagesOk}>
              They agree to WhatsApp messages when they miss training
            </Check>
          )}
          <Check checked={under18} onChange={setUnder18}>
            They are under 18
          </Check>
          {under18 ? (
            <div className="rounded-lg bg-chalk p-3">
              <Check checked={guardianOk} onChange={setGuardianOk}>
                A parent or guardian has agreed
              </Check>
              <p className="mt-2 text-sm text-steel">
                Absence follow-up, streaks and progress tracking stay off for under-18s.
              </p>
            </div>
          ) : null}
        </div>

        {error ? (
          <p role="alert" className="text-[15px] font-semibold text-p25">
            {error}
          </p>
        ) : null}
        <button type="submit" className={`${button.main} w-full`}>
          Add member
        </button>
      </form>
    </Sheet>
  );
}

function Check({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <label className="flex min-h-8 items-start gap-3">
      <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-ink" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}
