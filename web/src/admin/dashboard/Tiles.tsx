import Link from "next/link";
import type { ReactNode } from "react";
import type { Filters } from "../../server/filters.ts";
import type { Compared } from "../../server/reports.ts";
import { count, percent } from "../ui/format.ts";
import type { ListLink } from "./links.ts";
import { money } from "./labels.ts";
import { NotAffected } from "./Panel.tsx";
import type { Scope } from "./scope.ts";

interface Props {
  label: string;
  value: string;
  /** The change against the period before, or what the number covers. */
  detail: ReactNode;
  scope: Scope;
  filters: Filters;
  link?: ListLink;
  /** The number the page leads with. */
  lead?: boolean;
}

export function Tile({ label, value, detail, scope, filters, link, lead }: Props) {
  return (
    <div className={`gym-card dash-tile${lead ? " dash-tile--lead" : ""}`}>
      <dt className="dash-tile__label">{label}</dt>
      <dd className="dash-tile__value">
        {link ? (
          <Link href={link.href} prefetch={false} title={`Open ${link.opens}`}>
            {value}
            <span className="visually-hidden">. Open {link.opens}</span>
          </Link>
        ) : (
          value
        )}
      </dd>
      <dd className="dash-tile__detail">{detail}</dd>
      <dd>
        <NotAffected scope={scope} filters={filters} />
      </dd>
    </div>
  );
}

function Arrow({ up, tone }: { up: boolean; tone: "good" | "bad" | "open" }) {
  return (
    <svg className={`dash-arrow dash-arrow--${tone}`} viewBox="0 0 10 10" width="10" height="10" aria-hidden>
      <path d={up ? "M5 1l4 7H1z" : "M5 9l4-7H1z"} fill="currentColor" />
    </svg>
  );
}

interface ChangeProps {
  of: Compared<number>;
  unit: "rupees" | "count";
  on?: string;
  /** False when the period before is not fully on record. */
  comparable?: boolean;
}

/**
 * "Up 12% from 1,200", for amounts and counts. More is better for every number that uses it.
 * `on` names the earlier day when the number belongs to one day and not to the whole period.
 */
export function Change({ of: { current, previous }, unit, on, comparable = true }: ChangeProps) {
  if (!comparable) return <>No full period before</>;
  const write = unit === "rupees" ? money : count;
  const difference = current - previous;
  const before = on ? `on ${on}` : "in the period before";
  if (difference === 0) return <>Same as {before}</>;
  if (previous <= 0) return <>{write(previous)} {before}</>;
  const share = Math.round((Math.abs(difference) / previous) * 100);
  return (
    <>
      <Arrow up={difference > 0} tone={difference > 0 ? "good" : "bad"} />
      {difference > 0 ? "Up" : "Down"} {share < 1 ? "less than 1" : count(share)}% from {write(previous)}
      {on ? ` ${before}` : null}
    </>
  );
}

interface Share {
  part: number;
  whole: number;
}

/**
 * "Up 9 points from 25%", for shares. The points are the difference between the two percentages as shown.
 * Not marked good or bad: people from the period before have had longer to join or renew.
 */
export function PointsChange({ now: { part, whole }, before }: { now: Share; before: Share }) {
  if (before.whole === 0) return <>None in the period before</>;
  const points = Math.round((part / whole) * 100) - Math.round((before.part / before.whole) * 100);
  const was = percent(before.part, before.whole);
  if (points === 0) return <>Same as the period before, {was}</>;
  return (
    <>
      <Arrow up={points > 0} tone="open" />
      {points > 0 ? "Up" : "Down"} {Math.abs(points)} {Math.abs(points) === 1 ? "point" : "points"} from {was}
    </>
  );
}
