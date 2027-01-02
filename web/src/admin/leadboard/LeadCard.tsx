import { Link, Pill } from "@payloadcms/ui";
import type { ReactNode } from "react";
import { diffDays, plural } from "../../lib/dates.ts";
import type { Day } from "../../lib/types.ts";
import { BUTTON } from "../ui/button.ts";
import { formatPhone, shortDay } from "../ui/format.ts";
import { isOpen, reasonLabel, type Card } from "./board.ts";

interface Props {
  lead: Card;
  today: Day;
  /** Left out for a trainer, who may read leads but not change them. */
  actions?: { whatsApp: ReactNode; onMove: () => void; onFollowUp: () => void };
}

export function LeadCard({ lead, today, actions }: Props) {
  const open = isOpen(lead.stage);
  const waiting = lead.enquiredOn ? diffDays(today, lead.enquiredOn) : null;
  return (
    <li className="gym-card lb-card">
      <Link id={`lead-${lead.id}`} className="lb-card__name" href={`/admin/collections/leads/${lead.id}`} prefetch={false}>
        {lead.name}
      </Link>
      <p>{formatPhone(lead.phone)}</p>
      <p className="gym-note">
        {lead.source}
        {waiting !== null && open ? `, asked ${waiting === 0 ? "today" : `${plural(waiting, "day")} ago`}` : null}
      </p>
      {lead.stage === "trial" && lead.trialOn ? (
        <p>
          Free trial {lead.trialOn === today ? "today" : shortDay(lead.trialOn)}
          {lead.trialOn < today ? ". Did they come?" : ""}
        </p>
      ) : null}
      {lead.closedOn && !open ? (
        <p>
          {lead.stage === "joined" ? "Joined" : "Lost"} {shortDay(lead.closedOn)}
          {lead.stage === "lost" && lead.lostReason ? `: ${reasonLabel(lead.lostReason)?.toLowerCase()}` : ""}
        </p>
      ) : null}
      {open ? (
        <div className="lb-card__next">
          <FollowUp day={lead.followUpOn} today={today} />
          {actions ? (
            <button type="button" className="gym-link" onClick={actions.onFollowUp} aria-label={`Change the next follow-up with ${lead.name}`}>
              {lead.followUpOn ? "Change" : "Set"}
            </button>
          ) : null}
        </div>
      ) : null}
      {lead.memberId ? (
        <Link className="gym-link" href={`/admin/collections/members/${lead.memberId}`} prefetch={false}>
          Member page
        </Link>
      ) : actions ? (
        <div className="lb-card__actions">
          {open ? actions.whatsApp : null}
          <button type="button" className={BUTTON} onClick={actions.onMove} aria-label={`Move to another stage: ${lead.name}`}>
            Move to
          </button>
        </div>
      ) : null}
    </li>
  );
}

function FollowUp({ day, today }: { day: Day | null; today: Day }) {
  if (!day) return <span className="gym-note">No follow-up set</span>;
  if (day > today) return <span className="gym-note">Follow up {shortDay(day)}</span>;
  return (
    <Pill pillStyle="warning" size="small">
      {day === today ? "Follow up today" : `Overdue, ${shortDay(day)}`}
    </Pill>
  );
}
