import { Link } from "@payloadcms/ui";
import type { ReactNode } from "react";
import { diffDays } from "../../lib/dates.ts";
import type { Day } from "../../lib/types.ts";
import type { CheckInResult } from "../../server/actions.ts";
import { BUTTON } from "../ui/button.ts";
import { longDay, rupees } from "../ui/format.ts";
import type { Found } from "./findMembers.ts";

interface Props {
  member: Found;
  result: CheckInResult;
  today: Day;
  /** When they came in today, once the list below knows it. */
  at?: string;
  desk: boolean;
}

/** What the last check-in did, and what to say to the member before they walk on. */
export function Result({ member, result, today, at, desk }: Props) {
  // Trainers see no money.
  const due = desk ? result.dueAmount : 0;
  const endsSoon = !result.expired && member.planEndsOn !== null && diffDays(member.planEndsOn, today) <= 7;
  const tone = result.expired ? "error" : due > 0 || endsSoon ? "warning" : "success";
  const page = `/admin/collections/members/${member.id}`;

  return (
    <div className={`banner banner--type-${tone} ci-result`}>
      <p className="ci-result__title">
        {result.already ? `${member.name} was already checked in today${at ? `, at ${at}` : ""}` : `${member.name} is checked in`}
      </p>
      {result.expired ? (
        <Note link={desk ? { href: page, text: member.planEndsOn ? "Renew the plan" : "Add a plan" } : undefined}>
          {member.planEndsOn ? `The plan ended on ${longDay(member.planEndsOn)}.` : "There is no plan yet."} The visit is recorded.
          {desk ? null : " Please ask them to see the front desk."}
        </Note>
      ) : null}
      {endsSoon ? (
        <Note link={desk ? { href: page, text: "Renew the plan" } : undefined}>
          {member.planEndsOn === today ? "The plan ends today." : `The plan ends on ${longDay(member.planEndsOn!)}.`}
        </Note>
      ) : null}
      {due > 0 ? <Note link={{ href: page, text: "Take a payment" }}>{rupees(due)} is due.</Note> : null}
      {result.resumed ? <Note>This visit ended the pause. Its unused days no longer count, so the plan ends that much sooner.</Note> : null}
    </div>
  );
}

function Note({ link, children }: { link?: { href: string; text: string }; children: ReactNode }) {
  return (
    <div className="ci-result__note">
      <p>{children}</p>
      {link ? (
        <Link className={BUTTON} href={link.href} prefetch={false}>
          {link.text}
        </Link>
      ) : null}
    </div>
  );
}
