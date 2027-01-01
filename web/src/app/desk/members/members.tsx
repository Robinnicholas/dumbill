"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { JoinSheet } from "@/components/join-sheet";
import { button, input, Loading } from "@/components/ui";
import { absenceOf, isPaused } from "@/lib/attention";
import { diffDays, listWeekdays, plural } from "@/lib/dates";
import { useGym } from "@/lib/store";
import type { Member } from "@/lib/types";

export function planStatus(member: Member, today: string): string {
  if (isPaused(member, today)) return "Paused";
  const left = diffDays(member.expiresOn, today);
  if (left < 0) return `Ended ${plural(-left, "day")} ago`;
  if (left === 0) return "Ends today";
  return `${plural(left, "day")} left`;
}

function lastSeen(member: Member, today: string): string {
  if (member.visits.length === 0) return "Not trained yet";
  const days = diffDays(today, member.visits[member.visits.length - 1]);
  if (days === 0) return "In today";
  if (isPaused(member, today) || member.under18) return `${plural(days, "day")} ago`;
  return `${plural(days, "day")} ago${absenceOf(member, today).level ? "" : ", on routine"}`;
}

export function Members() {
  const state = useGym();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);

  if (!state) return <Loading />;

  const q = query.trim().toLowerCase();
  const shown = state.members
    .filter((m) => m.name.toLowerCase().includes(q) || m.phone.includes(q.replace(/\s/g, "") || "x"))
    .toSorted((a, b) => a.name.localeCompare(b.name));

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="display text-[2rem] sm:text-4xl">{plural(state.members.length, "member")}</h1>
        <button type="button" className={button.main} onClick={() => setAdding(true)}>
          Add member
        </button>
      </div>
      <input
        className={`${input} mt-5`}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        aria-label="Search members"
        placeholder="Search by name or phone"
        autoComplete="off"
      />
      {shown.length === 0 ? (
        <p className="mt-5 text-steel">No member matches “{query}”.</p>
      ) : (
        <ul className="mt-4 divide-y divide-line overflow-hidden rounded-xl border border-line bg-sheet">
          {shown.map((m) => (
            <li key={m.id}>
              <Link
                href={`/desk/members/${m.id}`}
                className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 px-4 py-3 hover:bg-chalk sm:grid-cols-[minmax(0,1fr)_10rem_7rem]"
              >
                <span>
                  <span className="block font-bold">{m.name}</span>
                  <span className="block text-sm text-steel">{listWeekdays(m.trainingDays)}</span>
                </span>
                <span className="text-right text-[15px] sm:text-left">{lastSeen(m, state.today)}</span>
                <span className="col-start-2 text-right text-sm text-steel sm:col-start-3 sm:text-[15px]">
                  {planStatus(m, state.today)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {adding ? (
        <JoinSheet onClose={() => setAdding(false)} onJoined={(id) => router.push(`/desk/members/${id}`)} />
      ) : null}
    </div>
  );
}
