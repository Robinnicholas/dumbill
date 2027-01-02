import { Link, Pill } from "@payloadcms/ui";
import type { UIFieldServerProps } from "payload";
import type { ReactNode } from "react";
import { isPaused } from "../../lib/attention.ts";
import { diffDays } from "../../lib/dates.ts";
import { streakOf } from "../../lib/streak.ts";
import type { PillTone } from "../checkin/planStatus.ts";
import { clock, longDay, plural, rupees } from "../ui/format.ts";
import { listLink } from "../ui/links.ts";
import { last30Days } from "./attendance.ts";
import { AttendanceStrip } from "./AttendanceStrip.tsx";
import { loadPlanChoices } from "./choices.ts";
import { loadMember, type MemberPage } from "./loadMember.ts";
import { MemberActions } from "./MemberActions.tsx";
import { FollowUpLog, PlanAndPayments } from "./MemberHistory.tsx";
import { Measurements } from "./Measurements.tsx";
import { memberWhatsApp } from "./whatsApp.ts";
import "./members.css";

/** The top of a member's page: how they stand, what the desk can do about it, and the history behind it, folded. */
export async function MemberSummary({ id, req }: UIFieldServerProps) {
  if (!id || !req.user) return null;
  const page = await loadMember(req, req.user, String(id));
  if (!page) return null;
  const { today, desk, gym, settings, member, item, planEndsOn, covers, terms, measures } = page;
  const unpaid = terms.find((term) => term.due > 0);

  return (
    <div className="gym-member">
      <section className="gym-card gym-stack" aria-label="Membership">
        <Facts page={page} />
        {item ? <p>To follow up today: {[item.reason, ...item.also].join(" ")}</p> : null}
        <MemberActions
          member={{ id: member.id, name: member.name }}
          today={today}
          planEndsOn={planEndsOn}
          paused={isPaused(member, today)}
          desk={
            desk
              ? {
                  plans: await loadPlanChoices(req.payload, req.user),
                  unpaid: unpaid ? { plan: unpaid.plan, amount: unpaid.due } : null,
                  dueAmount: member.dueAmount,
                }
              : null
          }
          whatsApp={memberWhatsApp(member, item, gym, settings)}
        />
      </section>

      {desk ? (
        <Folded title="Plans and payments">
          <PlanAndPayments page={page} />
        </Folded>
      ) : null}
      <Folded title="Attendance" note={`${plural(last30Days(member, covers, today).visits, "visit")} in the last 30 days`}>
        <AttendanceStrip member={member} covers={covers} today={today} />
        <Streak page={page} />
        <div className="gym-row">
          <Link className="gym-link" href={listLink("attendance", [["member", "equals", member.id]])}>
            All visits
          </Link>
          {member.pauses.length > 0 ? (
            <Link className="gym-link" href={listLink("pauses", [["member", "equals", member.id]])}>
              All pauses
            </Link>
          ) : null}
        </div>
      </Folded>
      <Folded title="Follow-ups">
        <FollowUpLog page={page} />
      </Folded>
      {measures ? (
        <Folded title="Measurements">
          <Measurements page={page} />
        </Folded>
      ) : null}
    </div>
  );
}

/**
 * A part of the history, folded at first. Looks like Payload's folding block, which screen readers only announce as
 * "Toggle block", without its title or whether it is open.
 */
function Folded({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <details className="gym-fold">
      <summary>
        {title} {note ? <span className="gym-note">{note}</span> : null}
      </summary>
      <div className="gym-stack">{children}</div>
    </details>
  );
}

function statusOf({ member, planEndsOn, today }: MemberPage): { label: string; note?: string; tone: PillTone } {
  if (!planEndsOn) return { label: "No plan yet", tone: "warning" };
  const pause = member.pauses.find((p) => p.from <= today && today <= p.until);
  if (pause) return { label: "Paused", note: `Until ${longDay(pause.until)}`, tone: "light-gray" };
  const left = diffDays(planEndsOn, today);
  if (left < 0) return { label: "Lapsed", note: `For ${plural(-left, "day")}`, tone: "error" };
  if (left === 0) return { label: "Ends today", tone: "warning" };
  return { label: left <= 7 ? "Ending soon" : "Current", note: `${plural(left, "day")} left`, tone: left <= 7 ? "warning" : "success" };
}

function Facts({ page }: { page: MemberPage }) {
  const { member, today, desk, planEndsOn, planName, checkedInAt } = page;
  const status = statusOf(page);
  const lastVisit = member.visits.at(-1);

  return (
    <dl className="gym-facts">
      <div>
        <dt>Status</dt>
        <dd>
          <Pill pillStyle={status.tone} size="small">
            {status.label}
          </Pill>
        </dd>
        {status.note ? <dd className="gym-note">{status.note}</dd> : null}
      </div>
      <div>
        <dt>Plan</dt>
        <dd>{planName ?? "None"}</dd>
        {planEndsOn ? (
          <dd className="gym-note">
            {planEndsOn < today ? "Ended" : "Ends"} on {longDay(planEndsOn)}
          </dd>
        ) : null}
      </div>
      {desk ? (
        <div>
          <dt>Money due</dt>
          <dd>{member.dueAmount > 0 ? rupees(member.dueAmount) : "Nothing"}</dd>
        </div>
      ) : null}
      <div>
        <dt>Last visit</dt>
        <dd>{lastVisit ? daysAgo(diffDays(today, lastVisit)) : "Not yet"}</dd>
        {checkedInAt ? (
          <dd className="gym-note">Checked in at {clock(checkedInAt)}</dd>
        ) : lastVisit ? (
          <dd className="gym-note">{longDay(lastVisit)}</dd>
        ) : null}
      </div>
    </dl>
  );
}

function daysAgo(days: number): string {
  if (days === 0) return "Today";
  return days === 1 ? "Yesterday" : `${days} days ago`;
}

function Streak({ page: { member, planEndsOn, today } }: { page: MemberPage }) {
  if (member.under18) {
    return (
      <p className="gym-note">
        This member is under 18. Visits are recorded, but there are no missed days, streaks, rewards or measurements, and no follow-up when
        they stay away.
      </p>
    );
  }
  if (!planEndsOn || planEndsOn < today) {
    return <p className="gym-note">No routine to follow while there is no plan. It starts again with the next one.</p>;
  }
  const streak = streakOf(member, today);
  const reached = streak.due.map((reward) => `${reward.name} (${reward.weeks} weeks)`);

  return (
    <div>
      <p>
        <strong>{plural(streak.weeks, "week")} on routine.</strong>{" "}
        {plural(streak.done, "visit")} this week, {plural(streak.target, "day")} planned.
      </p>
      <p className="gym-note">
        {reached.length > 0 ? `Rewards reached: ${reached.join(", ")}. ` : "No reward reached yet. "}
        {streak.next ? `Next at ${streak.next.weeks} weeks: ${streak.next.name}.` : null}
      </p>
    </div>
  );
}
