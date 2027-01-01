"use client";

import { useState } from "react";
import { addEnquiry, cleanPhone } from "@/lib/actions";
import { firstName } from "@/lib/attention";
import { GOALS } from "@/lib/goals";
import { update } from "@/lib/store";

const FIELD = "mt-1.5 min-h-12 w-full rounded-lg border border-line bg-white px-3 text-base font-normal text-ink";

export function TrialForm() {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [goal, setGoal] = useState<string>(GOALS[0]);
  const [error, setError] = useState("");
  const [sentTo, setSentTo] = useState("");

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const digits = cleanPhone(phone);
    if (!name.trim()) return setError("Tell us your name.");
    if (!digits) return setError("Check your phone number. It needs 10 digits.");
    update((s) => addEnquiry(s, { name: name.trim(), phone: digits, goal, source: "Website" }));
    setSentTo(firstName(name.trim()));
    setError("");
  }

  if (sentTo) {
    return (
      <div role="status" className="rounded-2xl bg-white p-6 text-ink">
        <p className="display text-2xl">Thanks, {sentTo}</p>
        <p className="mt-2">We&apos;ll call you today to fix a time for your free session.</p>
      </div>
    );
  }

  return (
    <form id="trial" onSubmit={submit} noValidate className="rounded-2xl bg-white p-5 text-ink sm:p-6">
      <h2 className="display text-2xl">Your first session is free</h2>
      <label className="mt-5 block text-sm font-semibold">
        Name
        <input className={FIELD} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
      </label>
      <label className="mt-4 block text-sm font-semibold">
        Phone
        <input className={FIELD} value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" inputMode="tel" autoComplete="tel" />
      </label>
      <label className="mt-4 block text-sm font-semibold">
        What do you want to do?
        <select className={FIELD} value={goal} onChange={(e) => setGoal(e.target.value)}>
          {GOALS.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
      </label>
      {error ? (
        <p role="alert" className="mt-3 text-[15px] font-semibold text-p25">
          {error}
        </p>
      ) : null}
      <button type="submit" className="mt-5 min-h-13 w-full rounded-lg bg-p25 text-base font-bold text-white hover:bg-[#a81e24]">
        Book my free session
      </button>
      <p className="mt-3 text-sm text-steel">We use your number only to arrange this session.</p>
    </form>
  );
}
