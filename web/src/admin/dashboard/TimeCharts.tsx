"use client";

import type { Role } from "../../access/gym.ts";
import { addDays, weekdayName, weekdayOf } from "../../lib/dates.ts";
import type { Day } from "../../lib/types.ts";
import type { Bucket, Filters } from "../../server/filters.ts";
import type { MemberFlowPoint, RevenuePoint } from "../../server/reports.ts";
import { count } from "../ui/format.ts";
import { ColumnChart, type Series, type Step } from "./ColumnChart.tsx";
import { dayMonth, money, monthName, periodText } from "./labels.ts";
import { dashboardLinks } from "./links.ts";

interface Props<Point> {
  points: Point[];
  bucket: Bucket;
  filters: Filters;
  today: Day;
  role: Role;
}

/** More columns than this cannot be told apart. The headline numbers still cover the whole period. */
const MOST_STEPS = 120;

function TooLong() {
  return <p className="gym-empty">This period is too long to draw month by month. Choose ten years or less.</p>;
}

/** The days each step covers. Steps are named by their first day and stay inside the period. */
function periodsOf(points: { start: Day }[], filters: Filters): { from: Day; to: Day }[] {
  return points.map(({ start }, i) => ({ from: start, to: i + 1 < points.length ? addDays(points[i + 1].start, -1) : filters.to }));
}

function stepNames(period: { from: Day; to: Day }, bucket: Bucket, index: number): Pick<Step, "label" | "title"> {
  if (bucket === "day") return { label: dayMonth(period.from), title: `${weekdayName(weekdayOf(period.from))} ${periodText(period)}` };
  if (bucket === "week") return { label: dayMonth(period.from), title: periodText(period) };
  const newYear = index === 0 || period.from.slice(5, 7) === "01";
  return { label: newYear ? `${monthName(period.from)} ’${period.from.slice(2, 4)}` : monthName(period.from), title: periodText(period) };
}

/** Short rupees for the axis: 500, 20K, 1.5L. One style for the whole axis. */
function axisMoney(value: number, largest: number): string {
  if (value === 0) return "₹0";
  if (value < 0) return `−${axisMoney(-value, largest)}`;
  if (largest >= 1_00_00_000) return `₹${value / 1_00_00_000}Cr`;
  if (largest >= 1_00_000) return `₹${value / 1_00_000}L`;
  if (largest >= 10_000) return `₹${value / 1_000}K`;
  return money(value);
}

const KINDS = [
  { key: "new", label: "New members", tone: "new" },
  { key: "renewal", label: "Renewals", tone: "renewal" },
  { key: "other", label: "Other", tone: "other" },
] as const;

export function RevenueChart({ points, bucket, filters, today, role }: Props<RevenuePoint>) {
  if (points.length > MOST_STEPS) return <TooLong />;
  const links = dashboardLinks(filters, today, role);
  const periods = periodsOf(points, filters);
  const series: Series[] = KINDS.map(({ key, label, tone }) => ({
    label,
    tone,
    total: money(points.reduce((sum, point) => sum + point[key], 0)),
    href: links.payments(filters, { kind: key }),
  }));
  const steps: Step[] = points.map((point, i) => ({
    ...stepNames(periods[i], bucket, i),
    values: KINDS.map(({ key }) => point[key]),
    href: links.payments(periods[i]),
    hrefFor: (kind) => links.payments(periods[i], { kind: KINDS[kind].key }),
  }));
  return <ColumnChart name="Revenue over time" series={series} steps={steps} write={money} writeAxis={axisMoney} totalLabel="Total" />;
}

export function MemberFlowChart({ points, bucket, filters, today, role }: Props<MemberFlowPoint>) {
  if (points.length > MOST_STEPS) return <TooLong />;
  const links = dashboardLinks(filters, today, role);
  const periods = periodsOf(points, filters);
  const total = (key: "joined" | "lapsed") => count(points.reduce((sum, point) => sum + point[key], 0));
  const series: Series[] = [
    { label: "Joined", tone: "new", total: total("joined"), href: links.joined(filters) },
    { label: "Lapsed", tone: "lapsed", down: true, total: total("lapsed"), href: links.lapsed(filters) },
  ];
  const steps: Step[] = points.map((point, i) => ({
    ...stepNames(periods[i], bucket, i),
    values: [point.joined, point.lapsed],
    hrefFor: (which) => (which === 0 ? links.joined(periods[i]) : links.lapsed(periods[i])),
  }));
  return <ColumnChart name="Members joined and lapsed" series={series} steps={steps} write={count} writeAxis={count} />;
}
