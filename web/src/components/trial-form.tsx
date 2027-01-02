"use client";

import { useState } from "react";
import { gym } from "@/config/gym";
import { cleanPhone } from "@/lib/actions";
import { firstName } from "@/lib/attention";
import { GOALS } from "@/lib/goals";

const FIELD = "mt-1.5 min-h-12 w-full rounded-lg border border-line bg-white px-3 text-base font-normal text-ink";

/** Adds a lead to the back office. Returns why it was refused, or null. */
async function send(lead: { name: string; phone: string; goal: string }): Promise<string | null> {
  try {
    const response = await fetch("/api/website/trial", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(lead),
    });
    if (response.ok) return null;
    const { error } = (await response.json()) as { error?: string };
    if (error) return error;
  } catch {
    // No connection, or an answer that is not ours. The visitor can do the same in both cases.
  }
  return `That did not go through. Try again, or call us on ${gym.phone}.`;
}

export function TrialForm() {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [goal, setGoal] = useState<string>(GOALS[0]);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState("");

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (sending) return;
    const digits = cleanPhone(phone);
    if (!name.trim()) return setError("Tell us your name.");
    if (!digits) return setError("Check your phone number. It needs 10 digits.");
    setError("");
    setSending(true);
    const refused = await send({ name: name.trim(), phone: digits, goal });
    setSending(false);
    if (refused) return setError(refused);
    setSentTo(firstName(name.trim()));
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
        <input className={FIELD} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" />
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
      <button
        type="submit"
        // Not "disabled": that would take the keyboard away from the button, also when it has to be pressed again.
        aria-disabled={sending}
        className="mt-5 min-h-13 w-full rounded-lg bg-p25 text-base font-bold text-white hover:bg-[#a81e24] aria-disabled:opacity-60"
      >
        {sending ? "Sending…" : "Book my free session"}
      </button>
      <p className="mt-3 text-sm text-steel">We use your number only to arrange this session.</p>
    </form>
  );
}
