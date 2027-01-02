import type { ReactNode } from "react";
import type { Filters } from "../../server/filters.ts";
import { notAffectedBy, type Scope } from "./scope.ts";

/** The result of one report: its numbers, or the fact that it failed. One failure leaves the rest of the page standing. */
export type Loaded<T> = { value: T } | { failed: true };

interface Props {
  title: string;
  /** Which filters change the panel. */
  scope: Scope;
  filters: Filters;
  /** The records behind the panel as a file. */
  download?: { what: "payments" | "leads"; query: string };
  children: ReactNode;
}

/** A card on the dashboard: title, content, and which of the chosen filters do not apply to it. */
export function Panel({ title, scope, filters, download, children }: Props) {
  return (
    <section className="gym-card dash-panel">
      <header>
        <h2 className="gym-heading">{title}</h2>
        {download ? (
          <a href={`/api/gym/export/${download.what}.csv${download.query ? `?${download.query}` : ""}`} download aria-label={`Export ${download.what} (CSV)`}>
            Export
          </a>
        ) : null}
      </header>
      {children}
      <NotAffected scope={scope} filters={filters} />
    </section>
  );
}

export function NotAffected({ scope, filters }: { scope: Scope; filters: Filters }) {
  const names = notAffectedBy(scope, filters);
  return names.length > 0 ? <span className="dash-scope">Not filtered by {names.join(" or ")}</span> : null;
}

/** Shows a report once it has loaded, or says so when it has not. */
export function Show<T>({ of, children }: { of: Loaded<T>; children: (value: T) => ReactNode }) {
  if ("value" in of) return children(of.value);
  return (
    <div className="gym-error" role="alert">
      This could not be loaded. Reload the page.
    </div>
  );
}
