"use client";

import Link from "next/link";
import { useState } from "react";
import { AttendanceGrid } from "@/components/attendance-grid";
import { ContactSheet } from "@/components/contact-sheet";
import { LiftChart } from "@/components/lift-chart";
import { toast } from "@/components/toast";
import { button, Choice, Loading, Sheet } from "@/components/ui";
import { gym, planOf, rupees, trainerOf, type PlanId } from "@/config/gym";
import { checkIn, formatPhone, payDues, pauseMember, renewMember, resumeMember } from "@/lib/actions";
import { buildAttention, firstName, isPaused, type AttentionItem } from "@/lib/attention";
import { listWeekdays, longDay, plural, shortDay } from "@/lib/dates";
import { timeNow, update, useGym } from "@/lib/store";
import { streakOf } from "@/lib/streak";
import type { Contact, Reply } from "@/lib/types";
import { planStatus } from "../members";

const KIND: Record<Contact["kind"], string> = {
  missed: "Missed a training day",
  week: "Away a week",
  call: "Away 10 days or more",
  manager: "Away 3 weeks or more",
  expiry: "Plan end notice",
  dues: "Payment reminder",
  task: "Call back",
};

const REPLY: Record<Reply, string> = {
  coming: "Said they're coming.",
  pause: "Asked to pause.",
  "call-me": "Asked for a call.",
  "no-answer": "No answer.",
};

export function Profile({ id }: { id: string }) {
  const state = useGym();
  const [contact, setContact] = useState<AttentionItem | null>(null);
  const [sheet, setSheet] = useState<"renew" | "pause" | null>(null);
  const [planId, setPlanId] = useState<PlanId>(gym.plans[0].id);

  if (!state) return <Loading />;
  const member = state.members.find((m) => m.id === id);
  if (!member) {
    return (
      <div>
        <h1 className="display text-3xl">Member not found</h1>
        <p className="mt-2 text-steel">They may have been cleared when the demo was reset.</p>
        <Link href="/desk/members" className={`${button.plain} mt-5`}>
          All members
        </Link>
      </div>
    );
  }

  const { today } = state;
  const first = firstName(member.name);
  const paused = isPaused(member, today);
  const inToday = state.checkins.some((c) => c.memberId === member.id);
  const item = buildAttention(state).find((i) => i.subject.id === member.id);
  const streak = member.under18 ? null : streakOf(member, today);

  return (
    <div className="max-w-3xl">
      <Link href="/desk/members" className="text-sm font-semibold text-steel hover:text-ink">
        All members
      </Link>
      <h1 className="display mt-2 text-[2rem] sm:text-4xl">{member.name}</h1>
      <p className="mt-2 text-steel">
        {formatPhone(member.phone)}. Trains {listWeekdays(member.trainingDays)} with {trainerOf(member.trainerId).name}.
      </p>

      {item ? (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-sheet p-4">
          <div>
            <p className="font-semibold">{item.reason}</p>
            {item.also.map((a) => (
              <p key={a} className="text-sm text-steel">
                Also: {a}
              </p>
            ))}
          </div>
          <button type="button" className={button.main} onClick={() => setContact(item)}>
            {item.channel === "call" ? "Call" : "Message"} {first}
          </button>
        </div>
      ) : null}

      <div className="mt-5 flex flex-wrap gap-2">
        <button
          type="button"
          className={button.plain}
          disabled={inToday}
          onClick={() => {
            update((s) => checkIn(s, member.id, timeNow()));
            toast(`${first} checked in`);
          }}
        >
          {inToday ? "In today" : "Check in"}
        </button>
        <button type="button" className={button.plain} onClick={() => setSheet("renew")}>
          Renew plan
        </button>
        {paused ? (
          <button
            type="button"
            className={button.plain}
            onClick={() => {
              update((s) => resumeMember(s, member.id));
              toast(`${first}'s plan is running again`);
            }}
          >
            End pause
          </button>
        ) : (
          <button type="button" className={button.plain} onClick={() => setSheet("pause")}>
            Pause plan
          </button>
        )}
        {member.dueAmount > 0 ? (
          <button
            type="button"
            className={button.plain}
            onClick={() => {
              update((s) => payDues(s, member.id));
              toast(`${rupees(member.dueAmount)} marked as paid`);
            }}
          >
            {rupees(member.dueAmount)} paid
          </button>
        ) : null}
      </div>

      <dl className="mt-8 grid grid-cols-2 gap-x-6 gap-y-5 border-y border-line py-5 sm:grid-cols-4">
        <Fact label="Plan" value={planOf(member.planId).name} />
        <Fact label="Ends" value={planStatus(member, today)} note={shortDay(member.expiresOn)} />
        <Fact label="To pay" value={member.dueAmount > 0 ? rupees(member.dueAmount) : "Nothing"} />
        <Fact
          label="On routine"
          value={streak ? plural(streak.weeks, "week") : "Not tracked"}
          note={streak ? `${streak.done} of ${streak.target} days this week` : "Under 18"}
        />
      </dl>

      <section className="mt-10">
        <h2 className="display text-xl">Attendance</h2>
        <AttendanceGrid member={member} today={today} />
      </section>

      {member.under18 ? (
        <p className="mt-10 rounded-xl border border-line bg-sheet p-4 text-[15px]">
          {first} is under 18. Absence follow-up, streaks and progress tracking are off.
        </p>
      ) : (
        <section className="mt-10">
          <h2 className="display text-xl">Strength</h2>
          <LiftChart lifts={member.lifts} />
        </section>
      )}

      <section className="mt-10">
        <h2 className="display text-xl">Follow-ups</h2>
        {member.contacts.length === 0 ? (
          <p className="mt-2 text-steel">None so far. Member since {longDay(member.startedOn)}.</p>
        ) : (
          <ul className="mt-2 divide-y divide-line">
            {member.contacts.toReversed().map((c, i) => (
              <li key={`${c.day}-${i}`} className="flex flex-wrap justify-between gap-x-4 py-2.5">
                <span>
                  {KIND[c.kind]}. {c.channel === "call" ? "Called." : "Messaged."} {c.reply ? REPLY[c.reply] : ""}
                </span>
                <span className="text-steel">{shortDay(c.day)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {contact ? <ContactSheet key={contact.key} item={contact} onClose={() => setContact(null)} /> : null}
      {sheet === "renew" ? (
        <Sheet title={`Renew ${first}'s plan`} onClose={() => setSheet(null)}>
          <Choice
            label="Plan"
            value={planId}
            options={gym.plans.map((p) => ({ id: p.id, name: p.name, note: rupees(p.price) }))}
            onChange={setPlanId}
          />
          <button
            type="button"
            className={`${button.main} mt-5 w-full`}
            onClick={() => {
              update((s) => renewMember(s, member.id, planId));
              toast(`${first}'s plan renewed`);
              setSheet(null);
            }}
          >
            Take {rupees(planOf(planId).price)} and renew
          </button>
        </Sheet>
      ) : null}
      {sheet === "pause" ? (
        <Sheet title={`Pause ${first}'s plan`} onClose={() => setSheet(null)}>
          <p className="mb-3 text-[15px] text-steel">Paused days are added to the end of the plan. No follow-ups go out.</p>
          <div className="grid grid-cols-3 gap-2">
            {[7, 14, 30].map((days) => (
              <button
                key={days}
                type="button"
                className={button.plain}
                onClick={() => {
                  update((s) => pauseMember(s, member.id, days));
                  toast(`${first}'s plan is paused for ${days} days`);
                  setSheet(null);
                }}
              >
                {days} days
              </button>
            ))}
          </div>
        </Sheet>
      ) : null}
    </div>
  );
}

function Fact({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div>
      <dt className="text-sm text-steel">{label}</dt>
      <dd className="mt-0.5 text-lg font-bold">{value}</dd>
      {note ? <dd className="text-sm text-steel">{note}</dd> : null}
    </div>
  );
}
