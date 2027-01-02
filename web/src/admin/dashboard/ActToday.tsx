import Link from "next/link";
import type { AttentionItem } from "../../lib/attention.ts";
import type { GymSettings, GymToday } from "../data.ts";
import { whatsAppFor } from "../ui/contact.ts";
import { formatPhone } from "../ui/format.ts";
import { Plate } from "../ui/Plate.tsx";
import { WhatsAppButton } from "../ui/WhatsAppButton.tsx";

const SHOWN = 8;

/** The top of today's follow-up list, in the order the follow-up rules put it. */
export function ActToday({ gym, settings }: { gym: GymToday; settings: GymSettings }) {
  if (gym.items.length === 0) {
    return <p className="gym-empty">Nobody needs a follow-up today.</p>;
  }
  return (
    <ul className="dash-act">
      {gym.items.slice(0, SHOWN).map((item) => (
        <li key={item.key} className="dash-act__row">
          <Plate weight={item.weight} count={item.count} unit={item.unit} small />
          <div className="dash-act__text">
            <Link className="dash-act__name" href={recordOf(item)} prefetch={false}>
              {item.name}
            </Link>
            <p>{[item.reason, ...item.also].join(" ")}</p>
            <p className="gym-note">For {item.who.name}</p>
          </div>
          <div className="dash-act__button">
            {item.channel === "call" ? (
              <a className="gym-btn gym-btn--small" href={`tel:+91${item.phone}`}>
                Call {formatPhone(item.phone)}
              </a>
            ) : (
              <WhatsAppButton {...whatsAppFor(item, gym, settings)} variant="small" />
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

function recordOf(item: AttentionItem): string {
  return `/admin/collections/${item.subject.type === "member" ? "members" : "leads"}/${item.subject.id}`;
}
