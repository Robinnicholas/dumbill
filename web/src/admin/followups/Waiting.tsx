import { Link } from "@payloadcms/ui";
import type { Member } from "../../lib/types.ts";
import type { GymToday } from "../data.ts";
import { shortDay } from "../ui/format.ts";
import { personOf } from "./person.ts";
import { ReplyButton } from "./ReplyButton.tsx";

/** Members messaged about missed days, until they answer or come in. */
export function Waiting({ gym, members }: { gym: GymToday; members: Member[] }) {
  if (members.length === 0) return null;
  return (
    <section className="gym-stack" aria-labelledby="fu-waiting">
      <h2 id="fu-waiting" className="gym-heading">
        Waiting for a reply
      </h2>
      <ul className="fu-list">
        {members.map((member) => (
          <li key={member.id} className="fu-row">
            <div>
              <Link className="fu-row__name" href={`/admin/collections/members/${member.id}`} prefetch={false}>
                {member.name}
              </Link>
              <p className="gym-note">Opened in WhatsApp {shortDay(member.contacts.at(-1)!.day)}</p>
            </div>
            <div className="fu-row__actions">
              <ReplyButton label="They replied" person={personOf(member.id, gym)} today={gym.today} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
