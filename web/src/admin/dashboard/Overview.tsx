import { Link } from "@payloadcms/ui";
import type { Payload, ServerProps } from "payload";
import type { ReactNode } from "react";
import { DESK_ROLES, gymIdOf, hasRole, MONEY_ROLES } from "../../access/gym.ts";
import { plural } from "../../lib/dates.ts";
import { indiaDay } from "../../lib/india.ts";
import type { User } from "../../payload-types.ts";
import { dbOf } from "../../server/db.ts";
import { canCompare, filtersToQuery, parseFilters, previousPeriod } from "../../server/filters.ts";
import * as reports from "../../server/reports.ts";
import { loadGymSettings, loadGymToday } from "../data.ts";
import { BUTTON } from "../ui/button.ts";
import { count, percent } from "../ui/format.ts";
import { PageHead } from "../ui/Page.tsx";
import { BarList } from "./BarList.tsx";
import "./dashboard.css";
import { FilterShell } from "./FilterShell.tsx";
import { insightsFrom } from "./insights.ts";
import { money, periodText } from "./labels.ts";
import { dashboardLinks } from "./links.ts";
import { type Loaded, Panel, Show } from "./Panel.tsx";
import { Change, ShowTiles, Tile } from "./Tiles.tsx";
import { MemberFlowChart, RevenueChart } from "./TimeCharts.tsx";

interface Props extends ServerProps {
  searchParams?: Record<string, string | string[] | undefined>;
}

/**
 * The gym's numbers, at the top of Payload's own dashboard. Every number is defined in docs/metric-definitions.md and
 * comes from src/server/reports.ts.
 */
export async function Overview({ payload, searchParams, user: signedIn }: Props) {
  const user = signedIn as User | null | undefined;
  if (!user) return null;

  const gymId = gymIdOf(user);
  const today = indiaDay();
  const seesMoney = hasRole(user, MONEY_ROLES);
  const filters = parseFilters(searchParams ?? {}, today);
  // The exports can be narrowed by these two as well. The dashboard does not offer them, so it does not obey them.
  delete filters.source;
  delete filters.method;

  const db = await dbOf({ payload, transactionID: undefined });
  const load = <T,>(what: string, work: Promise<T>) => settle(payload, what, work);
  const [firstDay, choices, settings, gymToday, people, funnel, notVisiting, flow, cash] = await Promise.all([
    load("first day on record", reports.firstDayOnRecord(db, gymId)),
    load("filter choices", reports.filterChoices(db, gymId)),
    load("gym settings", loadGymSettings(payload, gymId)),
    load("follow-ups", loadGymToday(payload, gymId, hasRole(user, DESK_ROLES))),
    load("headline numbers", reports.peopleNumbers(db, gymId, filters, today)),
    load("lead funnel", reports.leadFunnel(db, gymId, filters)),
    load("members not coming", reports.notVisiting(db, gymId, filters, today)),
    seesMoney ? null : load("members joined and lapsed", reports.joinedAndLapsed(db, gymId, filters, today)),
    // Roles that may not see revenue never cause these queries to run.
    seesMoney
      ? Promise.all([
          load("money numbers", reports.moneyNumbers(db, gymId, filters)),
          load("revenue over time", reports.revenueOverTime(db, gymId, filters)),
          load("worth of plans ending", reports.endingWorth(db, gymId, filters, today)),
          load("old money due", reports.oldMoneyDue(db, gymId, filters, today)),
        ])
      : null,
  ]);
  const [moneyNumbers, revenue, ending, oldMoneyDue] = cash ?? [];

  const links = dashboardLinks(filters, today, user.role);
  const recordsFrom = valueOf(firstDay);
  const comparable = canCompare(filters, recordsFrom);
  const query = filtersToQuery(filters);
  const toFollowUp = valueOf(gymToday)?.items.length ?? 0;

  const unseen = valueOf(notVisiting);
  const insights = insightsFrom(
    {
      // What the plans are worth is money, so for other roles it stops here.
      notVisiting: unseen && { days: unseen.days, memberIds: unseen.memberIds, worth: seesMoney ? unseen.worth : undefined },
      ending: valueOf(ending),
      moneyDue: valueOf(moneyNumbers)?.moneyDue,
      oldMoneyDue: valueOf(oldMoneyDue),
    },
    links,
  );
  const insightsIncomplete = [notVisiting, ending, moneyNumbers, oldMoneyDue].some((part) => part && "failed" in part);
  const chart = { filters, today, role: user.role };
  const shared = { filters, comparable };

  return (
    <div className="gym-overview">
      <PageHead
        title={valueOf(settings)?.name ?? "Dashboard"}
        // Payload starts with its side menu closed on most laptops and on phones. These two are needed all day.
        actions={
          <>
            <Link className={BUTTON} href="/admin/follow-ups" prefetch={false}>
              Follow-ups{toFollowUp > 0 ? ` (${count(toFollowUp)} today)` : ""}
            </Link>
            <Link className={BUTTON} href="/admin/check-in" prefetch={false}>
              Check-in
            </Link>
          </>
        }
      />
      <FilterShell filters={filters} today={today} plans={valueOf(choices)?.plans ?? []} trainers={valueOf(choices)?.trainers ?? []}>
        <p>
          {periodText(filters)}
          {comparable ? `, compared with ${periodText(previousPeriod(filters))}` : null}
        </p>

        {"failed" in gymToday ? (
          <p className="gym-error" role="alert">
            Today&apos;s follow-ups could not be loaded. Reload the page.
          </p>
        ) : null}

        <dl className="dash-tiles">
          {moneyNumbers ? (
            <ShowTiles label="Revenue and money due" of={moneyNumbers}>
              {(numbers) => (
                <Tile
                  label="Revenue"
                  value={money(numbers.revenue.current)}
                  detail={<Change of={numbers.revenue} unit="rupees" comparable={comparable} />}
                  link={links.payments(filters)}
                  scope="revenue"
                  {...shared}
                />
              )}
            </ShowTiles>
          ) : null}
          <ShowTiles label="Members and leads" of={people}>
            {(numbers) => (
              <>
                <Tile
                  label="Active members"
                  value={count(numbers.activeMembers.current)}
                  detail={<Change of={numbers.activeMembers} unit="count" />}
                  link={links.active()?.href}
                  scope="members"
                  {...shared}
                />
                {seesMoney ? null : (
                  <Tile
                    label="New members"
                    value={count(numbers.newMembers.current)}
                    detail={<Change of={numbers.newMembers} unit="count" comparable={comparable} />}
                    link={links.joined(filters)}
                    scope="members"
                    {...shared}
                  />
                )}
                <Tile
                  label="Leads"
                  value={count(numbers.leads.current)}
                  detail={<Change of={numbers.leads} unit="count" comparable={comparable} />}
                  link={links.leads()}
                  scope="leads"
                  {...shared}
                />
                {seesMoney ? null : (
                  <Tile
                    label="Plans ending in 7 days"
                    value={count(numbers.endingIn7)}
                    detail="As of today"
                    link={links.endingIn(7).href}
                    scope="today"
                    {...shared}
                  />
                )}
              </>
            )}
          </ShowTiles>
          {moneyNumbers && "value" in moneyNumbers ? (
            <Tile
              label="Money due"
              value={money(moneyNumbers.value.moneyDue.amount)}
              detail={`From ${plural(moneyNumbers.value.moneyDue.members, "member")}, as of today`}
              link={links.moneyDue()?.href}
              scope="today"
              {...shared}
            />
          ) : null}
        </dl>

        {revenue ? (
          <Panel title="Revenue" scope="revenue" filters={filters} download={{ what: "payments", query }}>
            <Show of={revenue}>
              {({ points, bucket }) =>
                points.some((p) => p.new !== 0 || p.renewal !== 0 || p.other !== 0) ? (
                  <RevenueChart points={points} bucket={bucket} {...chart} />
                ) : (
                  <Empty>No payments in this period.</Empty>
                )
              }
            </Show>
          </Panel>
        ) : null}
        {flow ? (
          <Panel title="Members joined and lapsed" scope="members" filters={filters}>
            <Show of={flow}>
              {({ points, bucket }) =>
                points.some((p) => p.joined > 0 || p.lapsed > 0) ? (
                  <MemberFlowChart points={points} bucket={bucket} {...chart} />
                ) : (
                  <Empty>Nobody joined or lapsed in this period.</Empty>
                )
              }
            </Show>
          </Panel>
        ) : null}

        <div className="dash-pair">
          <Panel
            title="Leads"
            scope="leads"
            filters={filters}
            download={hasRole(user, DESK_ROLES) ? { what: "leads", query } : undefined}
          >
            <Show of={funnel}>
              {({ enquired, contacted, trial, joined }) =>
                enquired > 0 ? (
                  <BarList
                    bars={[
                      { key: "enquired", label: "Enquired", value: enquired, href: links.leads() },
                      { key: "contacted", label: "Contacted", value: contacted, href: links.leads([["contactedOn", "exists", true]]) },
                      { key: "trial", label: "Trial booked", value: trial, href: links.leads([["trialOn", "exists", true]]) },
                      { key: "joined", label: "Joined", value: joined, href: links.leads([["stage", "equals", "joined"]]) },
                    ].map((bar) => ({ ...bar, text: count(bar.value), share: percent(bar.value, enquired) }))}
                  />
                ) : (
                  <Empty>Nobody enquired in this period.</Empty>
                )
              }
            </Show>
          </Panel>
          {insights.length > 0 || insightsIncomplete ? (
            <Panel title="Worth a look" scope="today" filters={filters}>
              <ul className="dash-insights">
                {insights.map(({ text, link }) => (
                  <li key={text}>
                    {text}{" "}
                    {link ? (
                      <Link href={link.href} prefetch={false}>
                        Show<span className="visually-hidden"> {link.opens}</span>
                      </Link>
                    ) : null}
                  </li>
                ))}
              </ul>
              {insightsIncomplete ? (
                <p className="gym-error" role="alert">
                  Some numbers could not be loaded. Reload the page.
                </p>
              ) : null}
            </Panel>
          ) : null}
        </div>
      </FilterShell>
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="gym-empty">{children}</p>;
}

/** Waits for one report. If it fails the reason goes to the server's log and only its own panel says so. */
async function settle<T>(payload: Payload, what: string, work: Promise<T>): Promise<Loaded<T>> {
  try {
    return { value: await work };
  } catch (error) {
    payload.logger.error({ err: error, msg: `Dashboard: ${what} could not be loaded` });
    return { failed: true };
  }
}

function valueOf<T>(loaded: Loaded<T> | undefined): T | undefined {
  return loaded && "value" in loaded ? loaded.value : undefined;
}
