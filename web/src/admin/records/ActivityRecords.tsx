import { Link } from "@payloadcms/ui";
import type { DocumentViewServerProps } from "payload";
import { CHANNEL_OPTIONS, CONTACT_KIND_OPTIONS, REPLY_OPTIONS } from "../../collections/fields.ts";
import { diffDays, plural } from "../../lib/dates.ts";
import type { Lead, Member, User } from "../../payload-types.ts";
import { dayTime, longDay } from "../ui/format.ts";
import { RecordPage } from "./RecordPage.tsx";
import { Row } from "./Row.tsx";
import "./records.css";

// The pages of the records that the check-in desk and the follow-up list write. Nobody edits them.

function MemberLink({ member }: { member: Member }) {
  return <Link href={`/admin/collections/members/${member.id}`}>{member.name}</Link>;
}

function labelOf(options: { label: string; value: string }[], value: string | null | undefined): string {
  return options.find((option) => option.value === value)?.label ?? "–";
}

export async function CheckInRecord({ doc, initPageResult }: DocumentViewServerProps) {
  const { payload, user } = initPageResult.req;
  if (!user) return null;
  const visit = await payload.findByID({ collection: "attendance", id: doc.id, depth: 1, overrideAccess: false, user });
  const member = visit.member as Member;
  const by = visit.by as User | null | undefined;
  return (
    <RecordPage list={{ label: "Check-ins", href: "/admin/collections/attendance" }} title={`Visit by ${member.name}`}>
      <article className="gym-sheet">
        <dl>
          <Row label="Member">
            <MemberLink member={member} />
          </Row>
          <Row label="Checked in">{dayTime(visit.checkedInAt)}</Row>
          <Row label="Checked in by">{by?.name ?? "–"}</Row>
        </dl>
      </article>
    </RecordPage>
  );
}

export async function PauseRecord({ doc, initPageResult }: DocumentViewServerProps) {
  const { payload, user } = initPageResult.req;
  if (!user) return null;
  const pause = await payload.findByID({ collection: "pauses", id: doc.id, depth: 1, overrideAccess: false, user });
  const member = pause.member as Member;
  return (
    <RecordPage list={{ label: "Pauses", href: "/admin/collections/pauses" }} title={`Pause for ${member.name}`}>
      <article className="gym-sheet">
        <dl>
          <Row label="Member">
            <MemberLink member={member} />
          </Row>
          <Row label="From">{longDay(pause.from)}</Row>
          <Row label="Until">
            {longDay(pause.until)}, {plural(diffDays(pause.until, pause.from) + 1, "day")}
          </Row>
        </dl>
      </article>
    </RecordPage>
  );
}

export async function FollowUpRecord({ doc, initPageResult }: DocumentViewServerProps) {
  const { payload, user } = initPageResult.req;
  if (!user) return null;
  const contact = await payload.findByID({ collection: "contacts", id: doc.id, depth: 1, overrideAccess: false, user });
  const member = contact.member as Member | null | undefined;
  const lead = contact.lead as Lead | null | undefined;
  const by = contact.by as User | null | undefined;
  return (
    <RecordPage
      list={{ label: "Follow-up log", href: "/admin/collections/contacts" }}
      title={`Follow-up with ${(member ?? lead)?.name ?? "somebody who was removed"}`}
    >
      <article className="gym-sheet">
        <dl>
          {member ? (
            <Row label="Member">
              <MemberLink member={member} />
            </Row>
          ) : null}
          {lead ? (
            <Row label="Lead">
              <Link href={`/admin/collections/leads/${lead.id}`}>{lead.name}</Link>
            </Row>
          ) : null}
          <Row label="About">{labelOf(CONTACT_KIND_OPTIONS, contact.kind)}</Row>
          <Row label="How">{labelOf(CHANNEL_OPTIONS, contact.channel)}</Row>
          <Row label="When">{dayTime(contact.createdAt)}</Row>
          <Row label="Outcome">{contact.reply ? labelOf(REPLY_OPTIONS, contact.reply) : "None noted"}</Row>
          <Row label="By">{by?.name ?? "–"}</Row>
        </dl>
      </article>
      {contact.channel === "message" ? (
        <p className="gym-note gym-sheet__note">WhatsApp was opened with the message typed in. Whether it was sent is not known here.</p>
      ) : null}
    </RecordPage>
  );
}
