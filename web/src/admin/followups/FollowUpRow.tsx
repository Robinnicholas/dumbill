import { Link } from "@payloadcms/ui";
import type { AttentionItem } from "../../lib/attention.ts";
import type { ContactKind } from "../../lib/types.ts";
import { whatsappBlock } from "../../lib/whatsapp.ts";
import type { GymSettings, GymToday } from "../data.ts";
import { whatsAppFor } from "../ui/contact.ts";
import { formatPhone } from "../ui/format.ts";
import { Plate } from "../ui/Plate.tsx";
import { WhatsAppButton } from "../ui/WhatsAppButton.tsx";
import { personOf } from "./person.ts";
import { ReplyButton } from "./ReplyButton.tsx";

/** One person to follow up: how urgent, why, whose turn it is, and the button that does it. */
export function FollowUpRow({ item, gym, settings }: { item: AttentionItem; gym: GymToday; settings: GymSettings }) {
  const member = gym.state.members.find((one) => one.id === item.subject.id);
  return (
    <li className="fu-row">
      <Plate weight={item.weight} count={item.count} unit={item.unit} />
      <div className="fu-row__text">
        <p className="fu-row__name">
          <Link href={`/admin/collections/${member ? "members" : "leads"}/${item.subject.id}`} prefetch={false}>
            {item.name}
          </Link>{" "}
          <span className="gym-note">For {item.who.name}</span>
        </p>
        <p>{item.reason}</p>
        {item.also.map((reason) => (
          <p key={reason} className="gym-note">
            Also: {reason}
          </p>
        ))}
      </div>
      <div className="fu-row__actions">
        {member ? <MemberActions item={item} gym={gym} settings={settings} /> : <LeadActions item={item} gym={gym} settings={settings} />}
      </div>
    </li>
  );
}

function LeadActions({ item, gym, settings }: { item: AttentionItem; gym: GymToday; settings: GymSettings }) {
  return (
    <>
      <WhatsAppButton {...whatsAppFor(item, gym, settings)} variant="small" />
      <Link className="gym-btn gym-btn--small" href={`/admin/lead-board?q=${encodeURIComponent(item.name)}`} prefetch={false}>
        Lead board
      </Link>
    </>
  );
}

function MemberActions({ item, gym, settings }: { item: AttentionItem; gym: GymToday; settings: GymSettings }) {
  const whatsApp = whatsAppFor(item, gym, settings);
  const blocked = whatsApp.consent ? whatsappBlock(whatsApp.consent, whatsApp.purpose) !== null : false;
  const person = personOf(item.subject.id, gym);
  return (
    <>
      {item.channel === "message" ? <WhatsAppButton {...whatsApp} variant="small" /> : null}
      {item.channel === "call" || blocked ? (
        <>
          <a className="gym-btn gym-btn--small" href={`tel:+91${item.phone}`}>
            Call {formatPhone(item.phone)}
          </a>
          <ReplyButton
            label="Note the call"
            person={person}
            today={gym.today}
            call={{ kind: item.kind as ContactKind, step: item.step, taskId: item.taskId }}
          />
        </>
      ) : null}
    </>
  );
}
