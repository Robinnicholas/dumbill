"use client";

import { useState } from "react";
import { Barbell } from "@/components/barbell";
import { LiftChart } from "@/components/lift-chart";
import { toast } from "@/components/toast";
import { button, DayPicker, input, Loading } from "@/components/ui";
import { gym, planOf, rupees, trainerOf } from "@/config/gym";
import { checkIn, pauseMember, resumeMember, saveLift, setMessagesOk, setTrainingDays } from "@/lib/actions";
import { firstName, isPaused, nextTrainingDay } from "@/lib/attention";
import { longDay, plural, shortDay, weekdayOf } from "@/lib/dates";
import { timeNow, update, useGym } from "@/lib/store";
import { streakOf } from "@/lib/streak";
import type { Member, Weekday } from "@/lib/types";
import { LIFT_NAMES, SESSIONS, sessionFor, type Session } from "@/lib/workouts";

const TABS = ["Today", "Progress", "Plan"] as const;
type Tab = (typeof TABS)[number];

export function MemberApp() {
  const state = useGym();
  const [id, setId] = useState("m1");
  const [tab, setTab] = useState<Tab>("Today");

  if (!state) return <Loading />;
  const member = state.members.find((m) => m.id === id) ?? state.members[0];

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col md:flex-row md:items-start md:justify-center md:gap-12 md:py-10">
      <div className="border-b border-line bg-sheet p-4 md:w-64 md:rounded-xl md:border">
        <label className="text-sm font-semibold" htmlFor="as">
          See the app as
        </label>
        <select id="as" className={`${input} mt-1.5`} value={member.id} onChange={(e) => setId(e.target.value)}>
          {state.members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
              {m.under18 ? " (under 18)" : ""}
            </option>
          ))}
        </select>
        <p className="mt-2 hidden text-sm text-steel md:block">
          Only for the demo. Real members sign in and see their own page.
        </p>
      </div>

      <main className="flex w-full flex-1 flex-col bg-chalk md:bg-floor md:max-w-sm md:flex-none md:overflow-hidden md:rounded-[2rem] md:border-8 md:border-floor">
        <div className="flex-1 bg-chalk pb-20 md:max-h-[44rem] md:min-h-[40rem] md:overflow-y-auto md:pb-4">
          {tab === "Today" ? <TodayTab key={member.id} member={member} today={state.today} inToday={state.checkins.some((c) => c.memberId === member.id)} /> : null}
          {tab === "Progress" ? <ProgressTab member={member} /> : null}
          {tab === "Plan" ? <PlanTab member={member} today={state.today} /> : null}
        </div>
        <div
          role="tablist"
          aria-label="Member app"
          className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-3 border-t border-line bg-sheet pb-[env(safe-area-inset-bottom)] md:static"
        >
          {TABS.map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`min-h-14 border-t-3 text-[15px] font-semibold ${
                tab === t ? "border-ink text-ink" : "border-transparent text-steel"
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </main>
    </div>
  );
}

function TodayTab({ member, today, inToday }: { member: Member; today: string; inToday: boolean }) {
  const streak = member.under18 ? null : streakOf(member, today);
  const planned = sessionFor(member.trainingDays, weekdayOf(today));
  const [anyway, setAnyway] = useState(false);
  const session = planned ?? (anyway || inToday ? SESSIONS[0] : null);
  const left = streak ? Math.max(0, streak.target - streak.done) : 0;

  return (
    <>
      <div className="bg-floor px-5 pt-6 pb-6 text-white">
        <p className="text-sm text-white/75">{gym.name}</p>
        <h1 className="display mt-1 text-[1.75rem]">
          {inToday ? `You're in, ${firstName(member.name)}` : `Hi ${firstName(member.name)}`}
        </h1>
        {inToday ? null : (
          <button
            type="button"
            className="mt-4 min-h-13 w-full rounded-lg bg-white text-base font-bold text-ink hover:bg-white/90"
            onClick={() => {
              update((s) => checkIn(s, member.id, timeNow()));
              toast("Checked in. The front desk can see you");
            }}
          >
            Scan the desk code
          </button>
        )}

        {streak ? (
          <div className="mt-7">
            <div className="mb-3 flex items-baseline justify-between gap-3">
              <p className="text-lg font-bold">{plural(streak.weeks, "week")} on routine</p>
              <p className="text-sm text-white/75">
                {streak.target === 0 ? "Paused this week" : `${streak.done} of ${streak.target} days this week`}
              </p>
            </div>
            <Barbell weeks={streak.weeks} />
            <p className="mt-2 text-[15px] text-white/85">
              {left > 0 ? `${plural(left, "more day")} loads this week's plate. ` : ""}
              {streak.next ? `At ${streak.next.weeks} weeks: ${lower(streak.next.name)}.` : "Every reward earned. Keep going."}
            </p>
            {streak.restWeekLeft ? (
              <p className="mt-1 text-sm text-white/65">Busy week coming up? You can miss one and keep your plates.</p>
            ) : null}
            {streak.due.map((r) => (
              <p key={r.weeks} className="mt-3 rounded-lg bg-white/12 px-3 py-2.5 text-[15px] font-semibold">
                Collect at the desk: {lower(r.name)}
              </p>
            ))}
          </div>
        ) : null}
      </div>

      <div className="p-5">
        {session ? (
          <Workout key={session.name} member={member} session={session} today={today} />
        ) : (
          <div>
            <h2 className="display text-xl">Rest day</h2>
            <p className="mt-1.5 text-steel">Next training day is {nextTrainingDay(member, today)}.</p>
            <button type="button" className={`${button.plain} mt-4`} onClick={() => setAnyway(true)}>
              Train anyway
            </button>
          </div>
        )}
      </div>
    </>
  );
}

function lower(text: string) {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

function Workout({ member, session, today }: { member: Member; session: Session; today: string }) {
  const main = session.exercises.find((e) => e.lift)?.lift;
  const history = main ? (member.lifts[main] ?? []) : [];
  const saved = history.find((e) => e.day === today);
  const before = history.filter((e) => e.day !== today);
  const lastKg = before.at(-1)?.kg ?? 20;
  const [kg, setKg] = useState(saved?.kg ?? lastKg);
  const [done, setDone] = useState<Record<string, number>>({});
  const tracked = !member.under18 && main;

  return (
    <section>
      <p className="text-sm text-steel">From {trainerOf(member.trainerId).name}</p>
      <h2 className="display text-xl">{session.name}</h2>
      <ul className="mt-3 divide-y divide-line">
        {session.exercises.map((e) => {
          const count = done[e.name] ?? 0;
          return (
            <li key={e.name} className="py-4">
              <div className="flex items-baseline justify-between gap-3">
                <p className="font-bold">{e.name}</p>
                <p className="text-sm text-steel">
                  {e.sets} sets of {e.reps}
                </p>
              </div>
              {e.lift && tracked ? (
                <div className="mt-2.5 flex items-center gap-2">
                  <button type="button" aria-label="Less weight" className={`${button.plain} w-11 px-0 text-xl`} disabled={kg <= 2.5} onClick={() => setKg((k) => k - 2.5)}>
                    −
                  </button>
                  <p className="w-24 text-center text-xl font-bold" aria-live="polite">
                    {kg} kg
                  </p>
                  <button type="button" aria-label="More weight" className={`${button.plain} w-11 px-0 text-xl`} onClick={() => setKg((k) => k + 2.5)}>
                    +
                  </button>
                  {before.length > 0 ? <p className="ml-1 text-sm text-steel">Last time {lastKg} kg</p> : null}
                </div>
              ) : null}
              <div className="mt-2.5 flex gap-2" role="group" aria-label={`${e.name} sets`}>
                {Array.from({ length: e.sets }, (_, i) => {
                  const on = i < count;
                  return (
                    <button
                      key={i}
                      type="button"
                      aria-pressed={on}
                      aria-label={`Set ${i + 1}`}
                      onClick={() => setDone((d) => ({ ...d, [e.name]: on && i === count - 1 ? i : i + 1 }))}
                      className={`size-11 rounded-full border-2 text-[15px] font-bold ${
                        on ? "border-p10 bg-p10 text-white" : "border-line bg-sheet text-steel"
                      }`}
                    >
                      {i + 1}
                    </button>
                  );
                })}
              </div>
            </li>
          );
        })}
      </ul>
      {tracked ? (
        <button
          type="button"
          className={`${button.main} mt-2 w-full`}
          onClick={() => {
            const best = before.length > 0 && before.every((e) => e.kg < kg);
            update((s) => saveLift(s, member.id, main, kg));
            toast(best ? `New best: ${LIFT_NAMES[main]} ${kg} kg` : "Workout saved");
          }}
        >
          {saved ? "Update workout" : "Finish workout"}
        </button>
      ) : null}
    </section>
  );
}

function ProgressTab({ member }: { member: Member }) {
  if (member.under18) {
    return (
      <div className="p-5">
        <h1 className="display text-2xl">Progress</h1>
        <p className="mt-2">Progress tracking is off for members under 18. Ask your trainer how you&apos;re doing.</p>
      </div>
    );
  }
  const first = member.measurements[0];
  const last = member.measurements.at(-1);
  const bmi = last && member.heightCm ? last.weightKg / (member.heightCm / 100) ** 2 : null;

  return (
    <div className="p-5">
      <h1 className="display text-2xl">You&apos;re getting stronger</h1>
      <LiftChart lifts={member.lifts} />

      <h2 className="display mt-8 text-xl">Measurements</h2>
      {first && last ? (
        <>
          <dl className="mt-2 divide-y divide-line">
            <Change label="Waist" from={first.waistCm} to={last.waistCm} unit="cm" />
            <Change label="Weight" from={first.weightKg} to={last.weightKg} unit="kg" />
            {bmi ? (
              <div className="flex items-baseline justify-between py-3">
                <dt>BMI</dt>
                <dd className="font-bold">{bmi.toFixed(1)}</dd>
              </div>
            ) : null}
          </dl>
          <p className="mt-2 text-sm text-steel">
            Last measured {shortDay(last.day)}. BMI can&apos;t tell muscle from fat, so go by your waist and your lifts.
          </p>
        </>
      ) : (
        <p className="mt-2 text-steel">Ask {trainerOf(member.trainerId).name} to take your first measurements.</p>
      )}
    </div>
  );
}

function Change({ label, from, to, unit }: { label: string; from: number; to: number; unit: string }) {
  const diff = Math.round((to - from) * 10) / 10;
  return (
    <div className="flex items-baseline justify-between py-3">
      <dt>{label}</dt>
      <dd>
        <span className="font-bold">
          {to} {unit}
        </span>
        <span className="ml-2 text-sm text-steel">
          {diff === 0 ? "no change" : `${Math.abs(diff)} ${unit} ${diff < 0 ? "less" : "more"}`}
        </span>
      </dd>
    </div>
  );
}

function PlanTab({ member, today }: { member: Member; today: string }) {
  const paused = isPaused(member, today);
  const ended = member.expiresOn < today;
  return (
    <div className="space-y-8 p-5">
      <section>
        <h1 className="display text-2xl">Your plan: {planOf(member.planId).name}</h1>
        <p className="mt-1.5">
          {ended ? "Ended" : "Ends"} on {longDay(member.expiresOn)}.
          {member.dueAmount > 0 ? ` ${rupees(member.dueAmount)} to pay at the desk.` : ""}
        </p>
      </section>

      <section>
        <h2 className="mb-2 font-bold">My training days</h2>
        <DayPicker
          value={member.trainingDays}
          onChange={(days: Weekday[]) => {
            if (days.length === 0) return toast("Keep at least one training day", false);
            update((s) => setTrainingDays(s, member.id, days));
          }}
        />
        <p className="mt-2 text-sm text-steel">Change these whenever your week changes.</p>
      </section>

      <section>
        <h2 className="font-bold">Going away?</h2>
        {paused ? (
          <>
            <p className="mt-1 text-steel">Your plan is paused. It starts again when you check in.</p>
            <button
              type="button"
              className={`${button.plain} mt-3 w-full`}
              onClick={() => {
                update((s) => resumeMember(s, member.id));
                toast("Your plan is running again");
              }}
            >
              End pause now
            </button>
          </>
        ) : (
          <>
            <p className="mt-1 text-steel">Pause your plan. The days are added back at the end.</p>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {[7, 14, 30].map((days) => (
                <button
                  key={days}
                  type="button"
                  className={button.plain}
                  disabled={ended}
                  onClick={() => {
                    update((s) => pauseMember(s, member.id, days));
                    toast(`Paused for ${days} days`);
                  }}
                >
                  {days} days
                </button>
              ))}
            </div>
          </>
        )}
      </section>

      {member.under18 ? null : (
        <label className="flex items-start gap-3 border-t border-line pt-5">
          <input
            type="checkbox"
            className="mt-0.5 size-5 shrink-0 accent-ink"
            checked={member.messagesOk}
            onChange={(e) => update((s) => setMessagesOk(s, member.id, e.target.checked))}
          />
          <span>
            Message me on WhatsApp if I miss a training day
            <span className="block text-sm text-steel">Two a month at most. Turn it off any time.</span>
          </span>
        </label>
      )}
    </div>
  );
}
