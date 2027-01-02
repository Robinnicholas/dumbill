import { Link } from "@payloadcms/ui";
import type { ReactNode } from "react";
import type { Filters } from "../../server/filters.ts";
import type { Compared } from "../../server/reports.ts";
import { count } from "../ui/format.ts";
import { money } from "./labels.ts";
import { type Loaded, NotAffected } from "./Panel.tsx";
import type { Scope } from "./scope.ts";

interface Props {
  label: string;
  value: string;
  /** The change against the period before, or what the number covers. */
  detail: ReactNode;
  scope: Scope;
  filters: Filters;
  /** The list behind the number, where there is one that shows the same records. */
  link?: string;
}

export function Tile({ label, value, detail, scope, filters, link }: Props) {
  return (
    <div className="gym-card dash-tile">
      <dt>{label}</dt>
      <dd className="dash-tile__value">
        {link ? (
          <Link href={link} prefetch={false} aria-label={`${value}, ${label}. Show the list`}>
            {value}
          </Link>
        ) : (
          value
        )}
      </dd>
      <dd className="gym-note">
        {detail}
        <NotAffected scope={scope} filters={filters} />
      </dd>
    </div>
  );
}

/** Tiles that come from one report, or one tile that says which numbers are missing. */
export function ShowTiles<T>({ label, of, children }: { label: string; of: Loaded<T>; children: (value: T) => ReactNode }) {
  if ("value" in of) return children(of.value);
  return (
    <div className="gym-card dash-tile">
      <dt>{label}</dt>
      <dd role="alert">Could not be loaded. Reload the page.</dd>
    </div>
  );
}

interface ChangeProps {
  of: Compared<number>;
  unit: "rupees" | "count";
  /** False when the period before is not fully on record. */
  comparable?: boolean;
}

/** "Up 12% from 1,200", for amounts and counts. */
export function Change({ of: { current, previous }, unit, comparable = true }: ChangeProps) {
  if (!comparable) return "No full period before";
  const write = unit === "rupees" ? money : count;
  const difference = current - previous;
  if (difference === 0) return "Same as before";
  if (previous <= 0) return `${write(previous)} before`;
  const share = Math.round((Math.abs(difference) / previous) * 100);
  return `${difference > 0 ? "Up" : "Down"} ${share < 1 ? "less than 1" : count(share)}% from ${write(previous)}`;
}
