"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ContactSheet } from "@/components/contact-sheet";
import { JoinSheet } from "@/components/join-sheet";
import { toast } from "@/components/toast";
import { button, input, Loading } from "@/components/ui";
import { addEnquiry, bookTrial, cleanPhone, closeEnquiry, formatPhone, whoHasPhone } from "@/lib/actions";
import { buildAttention, firstName, type AttentionItem } from "@/lib/attention";
import { shortDay } from "@/lib/dates";
import { GOALS } from "@/lib/goals";
import { update, useGym } from "@/lib/store";
import type { Enquiry } from "@/lib/types";

export function Enquiries() {
  const state = useGym();
  const router = useRouter();
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [goal, setGoal] = useState<string>(GOALS[0]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState<AttentionItem | null>(null);
  const [joining, setJoining] = useState<Enquiry | null>(null);

  if (!state) return <Loading />;

  const openOnes = state.enquiries.filter((e) => e.status === "open");
  const now = openOnes.filter((e) => e.followUpOn <= state.today);
  const later = openOnes.filter((e) => e.followUpOn > state.today);
  const attention = new Map(buildAttention(state).map((i) => [i.subject.id, i]));

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!state) return;
    const digits = cleanPhone(phone);
    if (!name.trim()) return setError("Add a name.");
    if (!digits) return setError("Check the phone number. It needs 10 digits.");
    const taken = whoHasPhone(state, digits);
    if (taken) return setError(`That number is already saved for ${taken}.`);

    update((s) => addEnquiry(s, { name: name.trim(), phone: digits, goal, source: "Walk-in" }));
    toast(`${firstName(name.trim())} saved. Follow up tomorrow`);
    setName("");
    setPhone("");
    setError("");
    nameRef.current?.focus();
  }

  function rows(list: Enquiry[]) {
    return (
      <ul className="mt-3 divide-y divide-line overflow-hidden rounded-xl border border-line bg-sheet">
        {list.map((e) => {
          const item = attention.get(e.id);
          return (
            <li key={e.id} className="p-4">
              <p className="text-[17px] font-bold">
                {e.name}
                <span className="ml-2 text-sm font-medium text-steel">{formatPhone(e.phone)}</span>
              </p>
              <p className="mt-0.5 text-[15px] text-steel">
                {e.goal}. {e.source}, {e.createdOn === state?.today ? "today" : shortDay(e.createdOn)}.
                {e.trialOn ? ` Free trial ${e.trialOn === state?.today ? "today" : shortDay(e.trialOn)}.` : ""}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={button.main} onClick={() => setJoining(e)}>
                  Join
                </button>
                {item ? (
                  <button type="button" className={button.plain} onClick={() => setMessage(item)}>
                    Message
                  </button>
                ) : null}
                {e.trialOn ? null : (
                  <button
                    type="button"
                    className={button.plain}
                    onClick={() => {
                      update((s) => bookTrial(s, e.id, 1));
                      toast(`Free trial booked for ${firstName(e.name)} tomorrow`);
                    }}
                  >
                    Trial tomorrow
                  </button>
                )}
                <button
                  type="button"
                  className={button.quiet}
                  onClick={() => {
                    update((s) => closeEnquiry(s, e.id));
                    toast(`${firstName(e.name)}'s enquiry closed`);
                  }}
                >
                  Not joining
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div className="max-w-2xl">
      <h1 className="display text-[2rem] sm:text-4xl">New enquiry</h1>
      <form onSubmit={submit} noValidate className="mt-5 rounded-xl border border-line bg-sheet p-4 sm:p-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-semibold">
            Name
            <input
              ref={nameRef}
              className={`${input} mt-1.5 font-normal`}
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="off"
              enterKeyHint="next"
            />
          </label>
          <label className="text-sm font-semibold">
            Phone
            <input
              className={`${input} mt-1.5 font-normal`}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              type="tel"
              inputMode="tel"
              autoComplete="off"
              placeholder="10 digits"
              aria-invalid={error.includes("number") || undefined}
            />
          </label>
        </div>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Goal">
          {GOALS.map((g) => (
            <button
              key={g}
              type="button"
              aria-pressed={goal === g}
              onClick={() => setGoal(g)}
              className={`min-h-10 rounded-full border px-3.5 text-sm font-semibold ${
                goal === g ? "border-ink bg-ink text-white" : "border-line text-steel hover:text-ink"
              }`}
            >
              {g}
            </button>
          ))}
        </div>
        {error ? (
          <p role="alert" className="mt-3 text-[15px] font-semibold text-p25">
            {error}
          </p>
        ) : null}
        <button type="submit" className={`${button.main} mt-4 w-full sm:w-auto`}>
          Save enquiry
        </button>
      </form>

      <h2 className="display mt-10 text-xl">Follow up today</h2>
      {now.length > 0 ? rows(now) : <p className="mt-2 text-steel">Nobody is waiting for a call today.</p>}

      {later.length > 0 ? (
        <>
          <h2 className="display mt-10 text-xl">Later</h2>
          {rows(later)}
        </>
      ) : null}

      {message ? <ContactSheet key={message.key} item={message} onClose={() => setMessage(null)} /> : null}
      {joining ? (
        <JoinSheet
          enquiry={joining}
          onClose={() => setJoining(null)}
          onJoined={(id) => router.push(`/desk/members/${id}`)}
        />
      ) : null}
    </div>
  );
}
