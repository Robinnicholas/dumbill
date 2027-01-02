import { Link, Pill } from "@payloadcms/ui";
import { plateLabel, type AttentionItem, type Weight } from "../../lib/attention.ts";
import type { ContactKind } from "../../lib/types.ts";
import { whatsappBlock } from "../../lib/whatsapp.ts";
import type { GymSettings, GymToday } from "../data.ts";
import { BUTTON } from "../ui/button.ts";
import { whatsAppFor } from "../ui/contact.ts";
import { formatPhone } from "../ui/format.ts";
import { WhatsAppButton } from "../ui/WhatsAppButton.tsx";
import { personOf } from "./person.ts";
import { ReplyButton } from "./ReplyButton.tsx";

const URGENCY = { 25: "error", 20: "warning", 15: "light-gray", 10: "light-gray" } as const satisfies Record<Weight, string>;

/** One person to follow up: why, whose turn it is, and the button that does it. */
export function FollowUpRow({ item, gym, settings }: { item: AttentionItem; gym: GymToday; settings: GymSettings }) {
  const member = gym.state.members.find((one) => one.id === item.subject.id);
  return (
    <li className="fu-row">
      <div>
        <div className="gym-row">
          <Link className="fu-row__name" href={`/admin/collections/${member ? "members" : "leads"}/${item.subject.id}`} prefetch={false}>
            {item.name}
          </Link>
          <Pill pillStyle={URGENCY[item.weight]} size="small">
            {plateLabel(item.count, item.unit)}
          </Pill>
        </div>
        <p>{[item.reason, ...item.also].join(" ")}</p>
        <p className="gym-note">For {item.who.name}</p>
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
      <WhatsAppButton {...whatsAppFor(item, gym, settings)} />
      <Link className={BUTTON} href={`/admin/lead-board?q=${encodeURIComponent(item.name)}`} prefetch={false}>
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
      {item.channel === "message" ? <WhatsAppButton {...whatsApp} /> : null}
      {item.channel === "call" || blocked ? (
        <>
          <a className={BUTTON} href={`tel:+91${item.phone}`}>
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
