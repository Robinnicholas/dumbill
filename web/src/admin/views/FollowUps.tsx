import { Link } from "@payloadcms/ui";
import type { AdminViewServerProps } from "payload";
import { DESK_ROLES, gymIdOf, hasRole } from "../../access/gym.ts";
import { waitingForReply } from "../../lib/attention.ts";
import { plural } from "../../lib/dates.ts";
import { loadGymSettings, loadGymToday, loadStaffNames, type GymToday } from "../data.ts";
import "../followups/followups.css";
import { FollowUpRow } from "../followups/FollowUpRow.tsx";
import { Narrow } from "../followups/Narrow.tsx";
import { RowList } from "../followups/RowList.tsx";
import { linkTo, ownRows, readChoice, topicsFor, topicsOf, type Choice } from "../followups/topics.ts";
import { Waiting } from "../followups/Waiting.tsx";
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
  const owing = gym.state.members.filter((member) => member.dueAmount > 0).length;
  const reminded = owing - rows.filter(({ topics }) => topics.has("money")).length;
  // A trainer's own list waits for the replies of their own members only.
  const waiting = waitingForReply(gym.state).filter((member) => user.role !== "trainer" || !mine || member.trainerId === user.id);

  return (
    <AdminPage
      view={view}
      title="Follow-ups"
      intro={shown.length > 0 ? `${plural(shown.length, "person", "people")} to follow up today, most urgent first.` : undefined}
      actions={
        gym.items.length > 0 ? (
          <Narrow
            choice={choice}
            own={own}
            people={people}
            topics={[{ id: "all", label: "Everything" }, ...topicsFor(user.role).map(({ id, label }) => ({ id, label }))]}
          />
        ) : undefined
      }
    >
      <div className="gym-stack">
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
          <p className="gym-empty">
            {mine && choice.about === "all" ? "Nobody for you to follow up today." : "Nobody on this part of the list today."}{" "}
            <Link className="gym-link" href={linkTo({ who: "all", about: "all" }, own)} prefetch={false}>
              Show all {count(gym.items.length)}
            </Link>
          </p>
        ) : (
          <p className="gym-empty">
            Nobody needs a follow-up today. New names appear when a planned day is missed, a plan is about to end or an enquiry is due.
          </p>
        )}

        <Waiting gym={gym} members={waiting} />
      </div>
    </AdminPage>
  );
}

/** Everybody with a row today, and whoever the URL names. Your own rows come right after "Everyone". */
function whoCanAct(gym: GymToday, choice: Choice, own: string | null, actors: Map<string, string>): { id: string; label: string }[] {
  const names = new Map(gym.items.map(({ who }) => [who.id, who.name]));
  if (choice.who !== "all") names.set(choice.who, actors.get(choice.who)!);
  if (own) names.delete(own);
  const others = [...names].map(([id, label]) => ({ id, label })).sort((a, b) => place(a.id) - place(b.id) || a.label.localeCompare(b.label));
  return [{ id: "all", label: "Everyone" }, ...(own ? [{ id: own, label: "Only mine" }] : []), ...others];
}

function place(id: string): number {
  return id === "desk" ? 0 : id === "owner" ? 2 : 1;
}
