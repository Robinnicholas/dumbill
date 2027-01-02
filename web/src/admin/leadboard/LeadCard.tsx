import { Link } from "@payloadcms/ui";
import type { ReactNode } from "react";
import { diffDays, plural } from "../../lib/dates.ts";
import type { Day } from "../../lib/types.ts";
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
      <p className="lb-card__line">
        {formatPhone(lead.phone)}
        {waiting !== null && open ? <span className="gym-note">{waiting === 0 ? "Asked today" : `Asked ${plural(waiting, "day")} ago`}</span> : null}
      </p>
      <p>
        {lead.source}
        {lead.goal ? <span className="gym-muted">, goal: {lead.goal.toLowerCase()}</span> : null}
      </p>
      {lead.stage === "trial" && lead.trialOn ? (
        <p>
          <strong>
            Free trial {lead.trialOn === today ? "today" : shortDay(lead.trialOn)}
            {lead.trialOn < today ? ". Did they come?" : ""}
          </strong>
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
            <button type="button" className="lb-change" onClick={actions.onFollowUp} aria-label={`Change the next follow-up with ${lead.name}`}>
              {lead.followUpOn ? "Change" : "Set"}
            </button>
          ) : null}
        </div>
      ) : null}
      {lead.owner || open ? <p className="gym-note">{lead.owner ? `Looked after by ${lead.owner}` : "Nobody looks after this lead yet"}</p> : null}
      {lead.memberId ? (
        <Link className="lb-change" href={`/admin/collections/members/${lead.memberId}`} prefetch={false}>
          Member page
        </Link>
      ) : actions ? (
        <div className="lb-card__actions">
          {open ? actions.whatsApp : null}
          <button type="button" className="gym-btn gym-btn--small" onClick={actions.onMove} aria-label={`Move ${lead.name} to another stage`}>
            Move to
          </button>
        </div>
      ) : null}
    </li>
  );
}

function FollowUp({ day, today }: { day: Day | null; today: Day }) {
  if (!day) return <span className="gym-note">No follow-up set</span>;
  if (day < today) return <span className="gym-badge gym-badge--p15">Overdue, {shortDay(day)}</span>;
  if (day === today) return <span className="gym-badge gym-badge--p10">Follow up today</span>;
  return <span className="gym-badge">Follow up {shortDay(day)}</span>;
}
