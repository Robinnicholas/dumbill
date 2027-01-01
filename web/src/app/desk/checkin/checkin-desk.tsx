"use client";

import { QRCodeSVG } from "qrcode.react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "@/components/toast";
import { button, input, Loading } from "@/components/ui";
import { checkIn, formatPhone } from "@/lib/actions";
import { firstName } from "@/lib/attention";
import { diffDays, plural } from "@/lib/dates";
import { timeNow, update, useGym } from "@/lib/store";
import type { Member } from "@/lib/types";

const CODE_SECONDS = 30;

/** Demo code only. The real one is signed by the server so it can't be guessed. */
function codeFor(slot: number): string {
  return String((slot * 7919) % 1_000_000).padStart(6, "0");
}

function useCode() {
  const [clock, setClock] = useState({ slot: 0, left: CODE_SECONDS });
  useEffect(() => {
    const tick = () => {
      const seconds = Math.floor(Date.now() / 1000);
      setClock({ slot: Math.floor(seconds / CODE_SECONDS), left: CODE_SECONDS - (seconds % CODE_SECONDS) });
    };
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, []);
  return { code: codeFor(clock.slot), left: clock.left };
}

function planNote(member: Member, today: string): { text: string; stop: boolean } {
  const left = diffDays(member.expiresOn, today);
  if (left < 0) return { text: `Plan ended ${plural(-left, "day")} ago. Ask about renewal.`, stop: true };
  if (member.dueAmount > 0) return { text: "Payment pending.", stop: true };
  if (left <= 7) return { text: left === 0 ? "Plan ends today." : `Plan ends in ${plural(left, "day")}.`, stop: false };
  return { text: "Plan active.", stop: false };
}

export function CheckinDesk() {
  const state = useGym();
  const [query, setQuery] = useState("");
  const [lastId, setLastId] = useState<string | null>(null);
  const { code, left } = useCode();

  if (!state) return <Loading />;

  const q = query.trim().toLowerCase();
  const digits = q.replace(/\D/g, "");
  const matches =
    q.length === 0
      ? []
      : state.members
          .filter((m) => m.name.toLowerCase().includes(q) || (digits.length > 2 && m.phone.includes(digits)))
          .slice(0, 6);
  const inToday = new Set(state.checkins.map((c) => c.memberId));
  const byId = new Map(state.members.map((m) => [m.id, m]));
  const last = lastId && inToday.has(lastId) ? byId.get(lastId) : undefined;

  function letIn(member: Member) {
    update((s) => checkIn(s, member.id, timeNow()));
    setLastId(member.id);
    setQuery("");
    toast(`${firstName(member.name)} checked in`);
  }

  return (
    <div>
      <h1 className="display text-[2rem] sm:text-4xl">Check in</h1>
      <div className="mt-5 grid gap-8 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <div>
          <label className="text-sm font-semibold" htmlFor="find">
            Find a member by name or phone
          </label>
          <input
            id="find"
            className={`${input} mt-1.5 min-h-13 text-lg`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
            placeholder="Start typing"
          />
          {q && matches.length === 0 ? <p className="mt-3 text-steel">No member matches “{query}”.</p> : null}
          {matches.length > 0 ? (
            <ul className="mt-3 divide-y divide-line overflow-hidden rounded-xl border border-line bg-sheet">
              {matches.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-3 p-3 pl-4">
                  <div className="min-w-0">
                    <p className="font-bold">{m.name}</p>
                    <p className="text-sm text-steel">
                      {formatPhone(m.phone)}. {planNote(m, state.today).text}
                    </p>
                  </div>
                  {inToday.has(m.id) ? (
                    <span className="px-3 text-sm font-semibold text-steel">Already in</span>
                  ) : (
                    <button type="button" className={button.main} onClick={() => letIn(m)}>
                      Check in
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : null}

          {last ? <Welcome member={last} today={state.today} /> : null}

          <h2 className="display mt-10 text-xl">Trained today</h2>
          {state.checkins.length === 0 ? (
            <p className="mt-2 text-steel">Nobody yet.</p>
          ) : (
            <ul className="mt-2 divide-y divide-line">
              {state.checkins.map((c) => {
                const m = byId.get(c.memberId);
                return m ? (
                  <li key={c.memberId} className="flex justify-between gap-4 py-2.5">
                    <Link href={`/desk/members/${m.id}`} className="font-semibold hover:underline">
                      {m.name}
                    </Link>
                    <span className="text-steel">{c.time}</span>
                  </li>
                ) : null;
              })}
            </ul>
          )}
        </div>

        <section className="rounded-xl bg-floor p-5 text-center text-white lg:self-start">
          <h2 className="display text-lg">Scan to check in</h2>
          <div className="mx-auto mt-4 w-full max-w-56 rounded-lg bg-white p-4">
            <QRCodeSVG value={`GYM-DEMO-${code}`} className="h-auto w-full" title="Check-in code" />
          </div>
          <p className="mt-4 text-3xl font-bold tracking-[0.12em]">{code}</p>
          <p className="mt-1 text-sm text-white/75">New code in {plural(left, "second")}</p>
          <p className="mt-4 border-t border-white/20 pt-4 text-left text-sm text-white/75">
            The code keeps changing, so a photo sent to a friend won&apos;t work. Phone scanning starts once the trial is
            hosted. For now, use Member phone in the bar above.
          </p>
        </section>
      </div>
    </div>
  );
}

function Welcome({ member, today }: { member: Member; today: string }) {
  const note = planNote(member, today);
  return (
    <div
      role="status"
      className={`mt-5 rounded-xl p-5 ${note.stop ? "bg-p15 text-ink" : "bg-p10 text-white"}`}
    >
      <p className="display text-2xl">{member.name} is in</p>
      <p className="mt-1 font-semibold">{note.text}</p>
    </div>
  );
}
