import { Link } from "@payloadcms/ui";
import type { AdminViewServerProps } from "payload";
import { DESK_ROLES, gymIdOf, hasRole } from "../../access/gym.ts";
import { indiaTime } from "../../lib/india.ts";
import type { Member, User } from "../../payload-types.ts";
import "../checkin/checkin.css";
import { Desk } from "../checkin/Desk.tsx";
import { plannedToday } from "../checkin/plannedToday.ts";
import { loadGymToday } from "../data.ts";
import { pausedToday } from "../followups/pausedToday.ts";
import { clock, count, plural } from "../ui/format.ts";
import { AdminPage } from "../ui/Page.tsx";

/** The screen for the counter: find a member, check them in, and see who has come today. */
export async function CheckIn(view: AdminViewServerProps) {
  const { payload, user } = view.initPageResult.req;
  // Signed out: the frame sends them to the login page.
  if (!user) {
    return (
      <AdminPage view={view} title="Check-in desk">
        {null}
      </AdminPage>
    );
  }
  const desk = hasRole(user, DESK_ROLES);
  const gym = await loadGymToday(payload, gymIdOf(user), desk);
  const { today, state } = gym;
  const asUser = { pagination: false, overrideAccess: false, user } as const;
  const [plans, visits] = await Promise.all([
    payload.find({ collection: "plans", depth: 0, ...asUser }),
    payload.find({
      collection: "attendance",
      where: { day: { equals: today } },
      sort: "-checkedInAt",
      depth: 1,
      select: { member: true, by: true, checkedInAt: true },
      populate: { members: { name: true }, users: { name: true } },
      ...asUser,
    }),
  ]);
  const checkIns = visits.docs.map(({ id, member, by, checkedInAt }) => ({
    id,
    member: member as Pick<Member, "id" | "name">,
    by: (by as Pick<User, "name"> | null)?.name ?? null,
    time: clock(indiaTime(new Date(checkedInAt))),
  }));
  const { planned, came } = plannedToday(state);

  return (
    <AdminPage view={view} title="Check-in desk">
      <div className="ci-layout">
        <Desk
          today={today}
          plans={Object.fromEntries(plans.docs.map((plan) => [plan.id, plan.name]))}
          paused={Object.fromEntries(pausedToday(state).map(({ member, until }) => [member.id, until]))}
          here={Object.fromEntries(checkIns.map(({ member, time }) => [member.id, time]))}
          desk={desk}
        />

        <section className="ci-today" aria-labelledby="ci-today">
          <h2 id="ci-today" className="gym-heading">
            Today: {plural(checkIns.length, "check-in")}
          </h2>
          {planned > 0 ? (
            <p className="gym-note">
              {count(came)} of the {count(planned)} members who planned to train today {came === 1 ? "has" : "have"} come so far.
            </p>
          ) : null}
          {checkIns.length > 0 ? (
            <div className="gym-card gym-card--flush gym-table-wrap">
              <table className="gym-table">
                <thead>
                  <tr>
                    <th scope="col">Time</th>
                    <th scope="col">Member</th>
                    <th scope="col">Checked in by</th>
                  </tr>
                </thead>
                <tbody>
                  {checkIns.map(({ id, member, by, time }) => (
                    <tr key={id}>
                      <td>{time}</td>
                      <td>
                        <Link href={`/admin/collections/members/${member.id}`} prefetch={false}>
                          {member.name}
                        </Link>
                      </td>
                      <td className="gym-muted">{by ?? "Not recorded"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="gym-card gym-empty">Nobody has checked in yet today. The first member you check in appears here.</p>
          )}
        </section>
      </div>
    </AdminPage>
  );
}
