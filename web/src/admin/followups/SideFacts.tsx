import { Link } from "@payloadcms/ui";
import { cameBack, restingMembers } from "../../lib/attention.ts";
import { plural } from "../../lib/dates.ts";
import type { Member } from "../../lib/types.ts";
import type { GymToday } from "../data.ts";
import { count, shortDay } from "../ui/format.ts";
import { pausedToday } from "./pausedToday.ts";
import { personOf } from "./person.ts";
import { ReplyButton } from "./ReplyButton.tsx";

/** Who is being looked after already, so nobody asks why they are not on the list. */
export function SideFacts({ gym, waiting, title }: { gym: GymToday; waiting: Member[]; title: string }) {
  const { state, today } = gym;
  const paused = pausedToday(state);
  const resting = restingMembers(state).length;
  const back = cameBack(state);

  return (
    <aside className="fu-side" aria-labelledby="fu-side-title">
      <h2 id="fu-side-title" className="gym-heading">
        {title}
      </h2>
      <section className="gym-card" id="waiting">
        <h3 className="gym-heading">Waiting for a reply</h3>
        {waiting.length > 0 ? (
          <ul className="fu-side__list">
            {waiting.map((member) => (
              <li key={member.id}>
                <span>
                  <MemberLink id={member.id} name={member.name} />
                  <span className="gym-note">
                    Opened in WhatsApp <span className="fu-side__day">{shortDay(member.contacts.at(-1)!.day)}</span>
                  </span>
                </span>
                <ReplyButton label="They replied" person={personOf(member.id, gym)} today={today} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="gym-note">Nobody. Members messaged about missed days wait here until they answer or come in.</p>
        )}
      </section>

      <section className="gym-card">
        <h3 className="gym-heading">On pause</h3>
        {paused.length > 0 ? (
          <ul className="fu-side__list">
            {paused
              .sort((a, b) => a.until.localeCompare(b.until))
              .map(({ member, until }) => (
                <li key={member.id}>
                  <MemberLink id={member.id} name={member.name} />
                  <span className="gym-note">until {shortDay(until)}</span>
                </li>
              ))}
          </ul>
        ) : (
          <p className="gym-note">No plan is paused today.</p>
        )}
        {resting > 0 ? (
          <p className="gym-note">
            {plural(resting, "other member")} {resting === 1 ? "has" : "have"} been away for two days or more without missing a planned day. They need no
            message.
          </p>
        ) : null}
      </section>

      <section className="gym-card">
        <h3 className="gym-heading">Came back after a follow-up</h3>
        {back.contacted > 0 ? (
          <>
            <p className="fu-side__number">
              {count(back.returned)} of {count(back.contacted)}
            </p>
            <p className="gym-note">
              Members contacted about missed days in the last 30 days who trained again within 7 days. A count, not proof that the follow-up was the
              reason.
            </p>
          </>
        ) : (
          <p className="gym-note">Nobody was contacted about missed days in the last 30 days.</p>
        )}
      </section>
    </aside>
  );
}

function MemberLink({ id, name }: { id: string; name: string }) {
  return (
    <Link className="fu-side__name" href={`/admin/collections/members/${id}`} prefetch={false}>
      {name}
    </Link>
  );
}
