import { Link } from "@payloadcms/ui";
import type { AdminViewServerProps } from "payload";
import { DESK_ROLES, gymIdOf, hasRole } from "../../access/gym.ts";
import { waitingForReply } from "../../lib/attention.ts";
import { plural } from "../../lib/dates.ts";
import { loadGymSettings, loadGymToday, loadStaffNames, type GymToday } from "../data.ts";
import "../followups/followups.css";
import { FollowUpRow } from "../followups/FollowUpRow.tsx";
import { RowList } from "../followups/RowList.tsx";
import { SideFacts } from "../followups/SideFacts.tsx";
import { linkTo, ownRows, readChoice, topicsFor, topicsOf, type Choice } from "../followups/topics.ts";
import { count } from "../ui/format.ts";
import { AdminPage } from "../ui/Page.tsx";

/** Everybody to follow up today, from the rules in src/lib/attention.ts, with the button that does it. */
export async function FollowUps(view: AdminViewServerProps) {
  const { payload, user } = view.initPageResult.req;
  // Signed out: the frame sends them to the login page.
  if (!user) {
    return (
      <AdminPage view={view} title="Follow-ups">
        {null}
      </AdminPage>
    );
  }
  const desk = hasRole(user, DESK_ROLES);
  const gymId = gymIdOf(user);
  const [gym, settings, staff] = await Promise.all([
    loadGymToday(payload, gymId, desk),
    loadGymSettings(payload, gymId),
    loadStaffNames(payload, gymId),
  ]);

  const own = ownRows(user);
  /** Everybody a row can be for, also on a day without rows for them. The rules name the first two. */
  const actors = new Map([["desk", "Front desk"], ["owner", "Owner"], ...staff]);
  for (const { who } of gym.items) actors.set(who.id, who.name);
  const choice = readChoice(view.searchParams ?? {}, user, actors);
  const rows = gym.items.map((item) => ({ item, topics: topicsOf(item, gym) }));
  const shown = rows.filter(
    ({ item, topics }) => (choice.who === "all" || item.who.id === choice.who) && (choice.about === "all" || topics.has(choice.about)),
  );
  const people = whoCanAct(gym, choice, own, actors);
  const mine = choice.who === own;
  const toDo = mine ? rows.filter(({ item }) => item.who.id === own).length : rows.length;
  const owing = gym.state.members.filter((member) => member.dueAmount > 0).length;
  const reminded = owing - rows.filter(({ topics }) => topics.has("money")).length;
  const ofTrainer = user.role === "trainer" && mine;
  const around = ofTrainer ? withMembersOf(gym, user.id) : gym;
  const waiting = waitingForReply(around.state);

  return (
    <AdminPage
      view={view}
      title="Follow-ups"
      intro={
        toDo > 0
          ? `${plural(toDo, "person", "people")} ${mine ? "for you " : ""}to follow up today, most urgent first. The heavier the plate, the sooner to act.`
          : undefined
      }
    >
      <div className="fu-layout">
        <div className="gym-stack">
          {gym.items.length > 0 ? (
            <nav className="fu-filters" aria-label="Narrow the list">
              <ul className="gym-chips" aria-label="Who should act">
                {people.map(({ id, label }) => (
                  <Chip
                    key={id}
                    href={linkTo({ ...choice, who: id }, own)}
                    label={label}
                    active={choice.who === id}
                    count={id === "all" ? rows.length : rows.filter(({ item }) => item.who.id === id).length}
                  />
                ))}
              </ul>
              <ul className="gym-chips" aria-label="What it is about">
                {[{ id: "all" as const, label: "Everything" }, ...topicsFor(user.role)].map(({ id, label }) => (
                  <Chip
                    key={id}
                    href={linkTo({ ...choice, about: id }, own)}
                    label={label}
                    active={choice.about === id}
                    count={
                      rows.filter(
                        ({ item, topics }) => (choice.who === "all" || item.who.id === choice.who) && (id === "all" || topics.has(id)),
                      ).length
                    }
                  />
                ))}
              </ul>
              {waiting.length > 0 ? (
                <a className="fu-jump" href="#waiting">
                  {count(waiting.length)} waiting for a reply
                </a>
              ) : null}
            </nav>
          ) : null}

          {choice.about === "money" && reminded > 0 ? (
            <p className="gym-note">
              {plural(owing, "member")} {owing === 1 ? "owes" : "owe"} money. {count(reminded)} of them {reminded === 1 ? "was" : "were"} reminded in the
              last 7 days, so today&apos;s list leaves them out.
            </p>
          ) : null}

          {shown.length > 0 ? (
            <RowList>
              {shown.map(({ item }) => (
                <FollowUpRow key={item.key} item={item} gym={gym} settings={settings} />
              ))}
            </RowList>
          ) : gym.items.length > 0 ? (
            <div className="gym-card gym-empty">
              <p>{mine && choice.about === "all" ? "Nobody for you to follow up today." : "Nobody on this part of the list today."}</p>
              <Link className="gym-btn" href={linkTo({ who: "all", about: "all" }, own)} prefetch={false}>
                Show all {count(gym.items.length)}
              </Link>
            </div>
          ) : (
            <div className="gym-card gym-empty">
              <p className="fu-clear">Nobody needs a follow-up today.</p>
              <p>New names appear when a planned day is missed, a plan is about to end or an enquiry is due.</p>
            </div>
          )}
        </div>

        <SideFacts gym={around} waiting={waiting} title={ofTrainer ? "Your members" : "All members"} />
      </div>
    </AdminPage>
  );
}

function Chip({ href, label, active, count: number }: { href: string; label: string; active: boolean; count: number }) {
  return (
    <li>
      <Link className="gym-chip" href={href} aria-current={active ? "true" : undefined} scroll={false} prefetch={false}>
        {label} <span className="gym-chip__count">{count(number)}</span>
      </Link>
    </li>
  );
}

/** Everybody with a row today, and whoever the URL names. Your own rows come right after "Everyone". */
function whoCanAct(gym: GymToday, choice: Choice, own: string | null, actors: Map<string, string>): { id: string; label: string }[] {
  const names = new Map(gym.items.map(({ who }) => [who.id, who.name]));
  if (choice.who !== "all") names.set(choice.who, actors.get(choice.who)!);
  if (own) names.delete(own);
  const others = [...names].map(([id, label]) => ({ id, label })).sort((a, b) => place(a.id) - place(b.id) || a.label.localeCompare(b.label));
  return [{ id: "all", label: "Everyone" }, ...(own ? [{ id: own, label: "Mine" }] : []), ...others];
}

function place(id: string): number {
  return id === "desk" ? 0 : id === "owner" ? 2 : 1;
}

function withMembersOf(gym: GymToday, trainerId: string): GymToday {
  return { ...gym, state: { ...gym.state, members: gym.state.members.filter((member) => member.trainerId === trainerId) } };
}
