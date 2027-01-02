import Link from "next/link";
import type { ReactNode } from "react";
import type { Filters } from "../../server/filters.ts";
import { notAffectedBy, type Scope } from "./scope.ts";

/** The result of one report: its numbers, or the fact that it failed. One failure leaves the rest of the page standing. */
export type Loaded<T> = { value: T } | { failed: true };

interface Props {
  title: string;
  /** One line under the title: what is being counted. */
  note?: ReactNode;
  /** Which filters change the panel. Leave both out for a panel that no filter changes and that says so itself. */
  scope?: Scope;
  filters?: Filters;
  link?: { href: string; text: string };
  className?: string;
  children: ReactNode;
}

/** A card on the dashboard: title, content, and which of the chosen filters do not apply to it. */
export function Panel({ title, note, scope, filters, link, className, children }: Props) {
  return (
    <section className={`gym-card dash-panel${className ? ` ${className}` : ""}`}>
      <header className="dash-panel__head">
        <div>
          <h2 className="gym-heading">{title}</h2>
          {note ? <p className="gym-note">{note}</p> : null}
        </div>
        {link ? (
          <Link className="dash-more" href={link.href} prefetch={false}>
            {link.text}
          </Link>
        ) : null}
      </header>
      {children}
      {scope && filters ? <NotAffected scope={scope} filters={filters} /> : null}
    </section>
  );
}

export function NotAffected({ scope, filters }: { scope: Scope; filters: Filters }) {
  const names = notAffectedBy(scope, filters);
  return names.length > 0 ? <p className="dash-scope">Not affected by: {names.join(", ")}.</p> : null;
}

/** Shows a report once it has loaded, or says what to do when it has not. */
export function Show<T>({ of, children }: { of: Loaded<T>; children: (value: T) => ReactNode }) {
  if ("value" in of) return children(of.value);
  return (
    <p className="gym-error" role="alert">
      This could not be loaded. Reload the page. If it happens again, tell the person who looks after this system.
    </p>
  );
}
