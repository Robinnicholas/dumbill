import { Gutter } from "@payloadcms/ui";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { AdminViewServerProps, Payload } from "payload";
import type { ReactNode } from "react";
import { DESK_ROLES, gymIdOf, hasRole, MONEY_ROLES } from "../../access/gym.ts";
import { plural } from "../../lib/dates.ts";
import { indiaDay } from "../../lib/india.ts";
import type { Day } from "../../lib/types.ts";
import { dbOf } from "../../server/db.ts";
import { canCompare, filtersToQuery, parseFilters, previousPeriod, type Filters } from "../../server/filters.ts";
import * as reports from "../../server/reports.ts";
import { ActToday } from "../dashboard/ActToday.tsx";
import { BarList, joinedText } from "../dashboard/BarList.tsx";
import { BusyHours } from "../dashboard/BusyHours.tsx";
import "../dashboard/dashboard.css";
import { FilterShell } from "../dashboard/FilterShell.tsx";
import { insightsFrom } from "../dashboard/insights.ts";
import { methodLabel, money, periodText, sourceLabel } from "../dashboard/labels.ts";
import { dashboardLinks, type DashboardLinks } from "../dashboard/links.ts";
import { type Loaded, NotAffected, Panel, Show } from "../dashboard/Panel.tsx";
import { Change, PointsChange, Tile } from "../dashboard/Tiles.tsx";
import { MemberFlowChart, RevenueChart } from "../dashboard/TimeCharts.tsx";
import { loadGymSettings, loadGymToday } from "../data.ts";
import { count, percent } from "../ui/format.ts";
import { PageHead } from "../ui/Page.tsx";

/** The dashboard: every number is defined in docs/metric-definitions.md and comes from src/server/reports.ts. */
export async function Dashboard({ initPageResult, searchParams }: AdminViewServerProps) {
  const { payload, user } = initPageResult.req;
  if (!user) redirect("/admin/login");

  const gymId = gymIdOf(user);
  const today = indiaDay();
  const seesMoney = hasRole(user, MONEY_ROLES);
  const filters = parseFilters(searchParams ?? {}, today);
  // The payment method only changes revenue.
  if (!seesMoney) delete filters.method;

  const db = await dbOf({ payload, transactionID: undefined });
  const load = <T,>(what: string, work: Promise<T>) => settle(payload, what, work);
  const [firstDay, choices, settings, act, people, flow, funnel, sources, hours, notVisiting, byTrainer, cash] = await Promise.all([
    load("first day on record", reports.firstDayOnRecord(db, gymId)),
    load("filter choices", reports.filterChoices(db, gymId)),
    load("gym settings", loadGymSettings(payload, gymId)),
    load("follow-ups", loadGymToday(payload, gymId, hasRole(user, DESK_ROLES))),
    load("headline numbers", reports.peopleNumbers(db, gymId, filters, today)),
    load("members joined and lapsed", reports.joinedAndLapsed(db, gymId, filters, today)),
    load("lead funnel", reports.leadFunnel(db, gymId, filters)),
    load("leads by source", reports.leadsBySource(db, gymId, filters)),
    load("busy hours", reports.busyHours(db, gymId, filters)),
    load("members not coming", reports.notVisiting(db, gymId, filters, today)),
    load("renewal by trainer", reports.renewalByTrainer(db, gymId, filters, today)),
    // Roles that may not see revenue never cause these queries to run.
    seesMoney
      ? Promise.all([
          load("money numbers", reports.moneyNumbers(db, gymId, filters)),
          load("revenue over time", reports.revenueOverTime(db, gymId, filters)),
          load("revenue by plan", reports.revenueByPlan(db, gymId, filters)),
          load("revenue by method", reports.revenueByMethod(db, gymId, filters)),
          load("revenue by lead source", reports.revenueBySource(db, gymId, filters)),
          load("worth of plans ending", reports.endingWorth(db, gymId, filters, today)),
          load("old money due", reports.oldMoneyDue(db, gymId, filters, today)),
        ])
      : null,
  ]);
  const [moneyNumbers, revenue, byPlan, byMethod, bySource, ending, oldMoneyDue] = cash ?? [];

  const links = dashboardLinks(filters, today, user.role);
  const paymentsLink = links.payments(filters);
  const checkInsLink = links.checkIns();
  const before = previousPeriod(filters);
  const recordsFrom = valueOf(firstDay);
  const comparable = canCompare(filters, recordsFrom);
  const query = filtersToQuery(filters);

  const unseen = valueOf(notVisiting);
  const insights = insightsFrom(
    {
      // What the plans are worth is money, so for other roles it stops here.
      notVisiting: unseen && { days: unseen.days, memberIds: unseen.memberIds, worth: seesMoney ? unseen.worth : undefined },
      ending: valueOf(ending),
      moneyDue: valueOf(moneyNumbers)?.moneyDue,
      oldMoneyDue: valueOf(oldMoneyDue),
      sources: valueOf(bySource),
      trainers: valueOf(byTrainer),
      hours: valueOf(hours),
    },
    filters,
    links,
  );
  const insightScopes = [...new Set(insights.map(({ scope }) => scope))];
  const insightsIncomplete = [notVisiting, ending, moneyNumbers, oldMoneyDue, bySource, byTrainer, hours].some(
    (part) => part && "failed" in part,
  );

  const chart = { filters, today, role: user.role };
  const flowPanel = (
    <Panel
      title="Members joined and lapsed"
      note="Lapsed: the last plan ended and was not renewed."
      scope="members"
      filters={filters}
    >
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
  );

  return (
    <Gutter className="gym-page">
      <PageHead
        gym={valueOf(settings)?.name}
        title="Dashboard"
        intro={
          recordsFrom && !comparable
            ? `${periodText(filters)}. Records begin on ${onDay(recordsFrom)}, so there is no full period before to compare with.`
            : `${periodText(filters)}, compared with ${comparedWith(filters.range)}${periodText(before)}.`
        }
        actions={
          <>
            {seesMoney ? <Download name="payments" query={query} /> : null}
            {hasRole(user, DESK_ROLES) ? <Download name="leads" query={query} /> : null}
          </>
        }
      />
      <FilterShell
        filters={filters}
        today={today}
        plans={valueOf(choices)?.plans ?? []}
        trainers={valueOf(choices)?.trainers ?? []}
        showMethod={seesMoney}
      >
        <section aria-label="Headline numbers">
          <dl className={seesMoney ? "dash-tiles" : "dash-tiles dash-tiles--seven"}>
            {moneyNumbers ? (
              "value" in moneyNumbers ? (
                <Tile
                  label="Revenue collected"
                  value={money(moneyNumbers.value.revenue.current)}
                  detail={<Change of={moneyNumbers.value.revenue} unit="rupees" comparable={comparable} />}
                  link={paymentsLink ? { href: paymentsLink, opens: "the payments behind this number" } : undefined}
                  scope="revenue"
                  filters={filters}
                  lead
                />
              ) : (
                <FailedTile label="Revenue and money due" lead />
              )
            ) : null}
            {"value" in people ? (
              <PeopleTiles
                people={people.value}
                links={links}
                filters={filters}
                before={onDay(before.to)}
                comparable={comparable}
                lead={!seesMoney}
              />
            ) : (
              <FailedTile label="Members and leads" lead={!seesMoney} />
            )}
            {moneyNumbers && "value" in moneyNumbers ? (
              <Tile
                label="Money due"
                value={money(moneyNumbers.value.moneyDue.amount)}
                detail={
                  moneyNumbers.value.moneyDue.members > 0
                    ? `From ${plural(moneyNumbers.value.moneyDue.members, "member")}, as of today`
                    : "As of today"
                }
                link={links.moneyDue()}
                scope="today"
                filters={filters}
              />
            ) : null}
          </dl>
        </section>

        <div className="dash-main">
          <Panel
            title="Act today"
            note={`${"value" in act && act.value.items.length > 0 ? `${plural(act.value.items.length, "person", "people")} to follow up, most urgent first. ` : ""}This list is for today and ignores the filters above.`}
            link={{ href: "/admin/follow-ups", text: "All follow-ups" }}
          >
            <Show of={act}>
              {(gym) => <Show of={settings}>{(gymSettings) => <ActToday gym={gym} settings={gymSettings} />}</Show>}
            </Show>
          </Panel>

          <div className="dash-side">
            {revenue ? (
              <Panel
                title="Revenue over time"
                note="Money collected, refunds taken off."
                scope="revenue"
                filters={filters}
              >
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
            ) : (
              flowPanel
            )}
            <section className="gym-card dash-panel">
              <header className="dash-panel__head">
                <h2 className="gym-heading">Insights</h2>
              </header>
              {insights.length > 0 ? (
                <div className="dash-insights">
                  {insightScopes.map((scope) => (
                    <div key={scope}>
                      <ul>
                        {insights
                          .filter((insight) => insight.scope === scope)
                          .map(({ text, link }) => (
                            <li key={text}>
                              {text}
                              {link ? (
                                <>
                                  {" "}
                                  <Link className="dash-more" href={link.href} prefetch={false}>
                                    Open {link.opens}
                                  </Link>
                                </>
                              ) : null}
                            </li>
                          ))}
                      </ul>
                      <NotAffected scope={scope} filters={filters} />
                    </div>
                  ))}
                </div>
              ) : insightsIncomplete ? null : (
                <Empty>There is not enough data in this period to say anything reliable.</Empty>
              )}
              {insightsIncomplete ? (
                <p className="gym-error" role="alert">
                  Some numbers could not be loaded, so insights are missing. Reload the page.
                </p>
              ) : null}
            </section>
          </div>
        </div>

        <div className="dash-pairs">
          {byPlan ? (
            <Panel title="Revenue by plan" scope="revenue" filters={filters}>
              <Show of={byPlan}>
                {(plans) =>
                  plans.length > 0 ? (
                    <BarList
                      bars={withShares(plans).map(({ planId, plan, amount, share }) => ({
                        key: planId ?? "other",
                        label: plan,
                        value: amount,
                        text: money(amount),
                        share,
                        href: links.payments(filters, { plan: planId }),
                      }))}
                    />
                  ) : (
                    <Empty>No payments in this period.</Empty>
                  )
                }
              </Show>
            </Panel>
          ) : null}
          {byMethod ? (
            <Panel title="Revenue by payment method" scope="revenue" filters={filters}>
              <Show of={byMethod}>
                {(methods) =>
                  methods.length > 0 ? (
                    <BarList
                      bars={withShares(methods).map(({ method, amount, share }) => ({
                        key: method,
                        label: methodLabel(method),
                        value: amount,
                        text: money(amount),
                        share,
                        href: links.payments(filters, { method }),
                      }))}
                    />
                  ) : (
                    <Empty>No payments in this period.</Empty>
                  )
                }
              </Show>
            </Panel>
          ) : null}
          {bySource ? (
            <Panel
              title="Revenue by lead source"
              note="Revenue by the source of the lead that became the member. Not recorded: members with no lead on record."
              scope="revenue"
              filters={filters}
            >
              <Show of={bySource}>
                {(groups) =>
                  groups.length > 0 ? (
                    // No links: the list of payments cannot be filtered by the member's lead source.
                    <BarList
                      bars={groups.map(({ source, amount, members }) => ({
                        key: source ?? "not-recorded",
                        label: source ? sourceLabel(source) : "Not recorded",
                        value: amount,
                        text: money(amount),
                        // A refund is not a payment, so a group of refunds alone has nobody who paid.
                        share: members > 0 ? `from ${plural(members, "member")}` : "refunds only",
                      }))}
                    />
                  ) : (
                    <Empty>No payments in this period.</Empty>
                  )
                }
              </Show>
            </Panel>
          ) : null}

          <Panel
            title="Lead funnel"
            note="How far the leads who enquired in this period have come. Some join without a trial. The lead board counts joined leads by the day they joined, so its number can differ."
            scope="leads"
            filters={filters}
          >
            <Show of={funnel}>
              {({ enquired, contacted, trial, joined, lost }) =>
                enquired > 0 ? (
                  <>
                    <BarList
                      bars={[
                        { key: "enquired", label: "Enquired", value: enquired, href: links.leads() },
                        { key: "contacted", label: "Contacted", value: contacted, href: links.leads([["contactedOn", "exists", true]]) },
                        { key: "trial", label: "Trial booked", value: trial, href: links.leads([["trialOn", "exists", true]]) },
                        { key: "joined", label: "Joined", value: joined, joined, href: links.leads([["stage", "equals", "joined"]]) },
                      ].map((bar) => ({ ...bar, text: count(bar.value), share: percent(bar.value, enquired) }))}
                    />
                    <p className="dash-lost">
                      <Link className="dash-more" href={links.leads([["stage", "equals", "lost"]])} prefetch={false}>
                        {count(lost)} lost
                      </Link>{" "}
                      ({percent(lost, enquired)}). They can have reached any step above except joined.
                    </p>
                  </>
                ) : (
                  <Empty>Nobody enquired in this period.</Empty>
                )
              }
            </Show>
          </Panel>
          <Panel
            title="Leads by source"
            note={
              <>
                <i className="dash-key dash-key--new dash-key--inline" aria-hidden /> Joined, out of all leads from that source.
              </>
            }
            scope="leads"
            filters={filters}
          >
            <Show of={sources}>
              {(list) =>
                list.length > 0 ? (
                  <BarList
                    bars={list.map(({ source, leads, joined }) => ({
                      key: source,
                      label: sourceLabel(source),
                      value: leads,
                      joined,
                      ...joinedText(joined, leads),
                      href: links.leads([], source),
                    }))}
                  />
                ) : (
                  <Empty>Nobody enquired in this period.</Empty>
                )
              }
            </Show>
          </Panel>

          {seesMoney ? flowPanel : null}
          <Panel
            title="Busy hours"
            note="Check-ins by weekday and hour."
            scope="members"
            filters={filters}
            link={checkInsLink ? { href: checkInsLink, text: "See check-ins" } : undefined}
            className="dash-wide"
          >
            <Show of={hours}>
              {(list) => (list.length > 0 ? <BusyHours hours={list} /> : <Empty>No check-ins in this period.</Empty>)}
            </Show>
          </Panel>
        </div>
      </FilterShell>
    </Gutter>
  );
}

/** Names the earlier period when it is not simply the days just before. */
function comparedWith(range: Filters["range"]): string {
  if (range === "month") return "the same days of the month before, ";
  if (range === "last-month") return "the month before, ";
  return "";
}

interface PeopleTilesProps {
  people: reports.PeopleNumbers;
  links: DashboardLinks;
  filters: ReturnType<typeof parseFilters>;
  /** The last day of the period before, which the earlier member count belongs to. */
  before: string;
  /** False when the period before is not fully on record. */
  comparable: boolean;
  /** Active members lead the page for roles that do not see revenue. */
  lead: boolean;
}

function PeopleTiles({ people, links, filters, before, comparable, lead }: PeopleTilesProps) {
  const { conversion, renewal } = people;
  const joined = links.joined(filters);
  return (
    <>
      <Tile
        label="Active members"
        value={count(people.activeMembers.current)}
        detail={<Change of={people.activeMembers} unit="count" on={before} />}
        link={links.active()}
        scope="members"
        filters={filters}
        lead={lead}
      />
      <Tile
        label="New members"
        value={count(people.newMembers.current)}
        detail={<Change of={people.newMembers} unit="count" comparable={comparable} />}
        link={joined ? { href: joined, opens: "members who joined in this period" } : undefined}
        scope="members"
        filters={filters}
      />
      <Tile
        label="Leads"
        value={count(people.leads.current)}
        detail={<Change of={people.leads} unit="count" comparable={comparable} />}
        link={{ href: links.leads(), opens: "leads who enquired in this period" }}
        scope="leads"
        filters={filters}
      />
      <Tile
        label="Lead conversion"
        value={percent(conversion.current.joined, conversion.current.leads)}
        detail={
          conversion.current.leads === 0 ? (
            "No leads in this period"
          ) : (
            <>
              {count(conversion.current.joined)} of {plural(conversion.current.leads, "lead")} joined so far
              {comparable ? (
                <>
                  <br />
                  <PointsChange
                    now={{ part: conversion.current.joined, whole: conversion.current.leads }}
                    before={{ part: conversion.previous.joined, whole: conversion.previous.leads }}
                  />
                </>
              ) : null}
            </>
          )
        }
        link={{ href: links.leads([["stage", "equals", "joined"]]), opens: "leads from this period who joined" }}
        scope="leads"
        filters={filters}
      />
      <Tile
        label="Renewal rate"
        value={percent(renewal.current.renewed, renewal.current.ended)}
        detail={
          renewal.current.ended === 0 ? (
            "No plans ended in this period"
          ) : (
            <>
              {count(renewal.current.renewed)} of {plural(renewal.current.ended, "ended plan")} renewed so far
              {comparable ? (
                <>
                  <br />
                  <PointsChange
                    now={{ part: renewal.current.renewed, whole: renewal.current.ended }}
                    before={{ part: renewal.previous.renewed, whole: renewal.previous.ended }}
                  />
                </>
              ) : null}
            </>
          )
        }
        link={links.ended()}
        scope="members"
        filters={filters}
      />
      {([7, 30] as const).map((days) => (
        <Tile
          key={days}
          label={`Plans ending in ${days} days`}
          value={count(days === 7 ? people.endingIn7 : people.endingIn30)}
          detail="As of today"
          link={links.endingIn(days)}
          scope="today"
          filters={filters}
        />
      ))}
    </>
  );
}

function FailedTile({ label, lead }: { label: string; lead: boolean }) {
  return (
    <div className={`gym-card dash-tile${lead ? " dash-tile--lead" : ""}`}>
      <dt className="dash-tile__label">{label}</dt>
      <dd className="gym-error">This could not be loaded. Reload the page.</dd>
    </div>
  );
}

function Download({ name, query }: { name: "payments" | "leads"; query: string }) {
  return (
    <a className="gym-btn" href={`/api/gym/export/${name}.csv${query ? `?${query}` : ""}`} download>
      Export {name} (CSV)
    </a>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="gym-empty">{children}</p>;
}

/** Adds each row's share of the total. Left out when refunds make the parts larger than the whole. */
function withShares<T extends { amount: number }>(rows: T[]): (T & { share?: string })[] {
  const total = rows.reduce((sum, row) => sum + row.amount, 0);
  const sound = rows.every((row) => row.amount >= 0);
  return rows.map((row) => ({
    ...row,
    share: !sound ? undefined : row.amount * 200 < total ? "<1%" : percent(row.amount, total),
  }));
}

/** "8 Jan 2027" */
function onDay(day: Day): string {
  return periodText({ from: day, to: day });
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
