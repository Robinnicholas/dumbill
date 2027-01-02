"use client";

import { useRouteTransition } from "@payloadcms/ui";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { SOURCE_OPTIONS } from "../../collections/fields.ts";
import { boardLink, NO_FILTERS, NO_OWNER, type BoardFilters } from "./board.ts";

/** Narrows the board. Every choice goes into the URL, so a reload or a shared link shows the same board. */
export function Filters({ filters, staff }: { filters: BoardFilters; staff: { id: string; name: string }[] }) {
  const router = useRouter();
  const { startRouteTransition } = useRouteTransition();
  const [q, setQ] = useState(filters.q);
  const active = Object.values(filters).some(Boolean);

  const show = (next: BoardFilters) => startRouteTransition(() => router.push(boardLink(next), { scroll: false }));

  return (
    <form
      className="lb-filters"
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        show({ ...filters, q: q.trim() });
      }}
    >
      <label className="gym-field lb-filters__search">
        <span className="gym-label">Name or phone</span>
        <input className="gym-input" type="search" autoComplete="off" value={q} onChange={(event) => setQ(event.target.value)} />
      </label>
      <button type="submit" className="gym-btn">
        Search
      </button>
      <label className="gym-field">
        <span className="gym-label">Source</span>
        <select className="gym-select" value={filters.source} onChange={(event) => show({ ...filters, q: q.trim(), source: event.target.value })}>
          <option value="">All sources</option>
          {SOURCE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label className="gym-field">
        <span className="gym-label">Looked after by</span>
        <select className="gym-select" value={filters.owner} onChange={(event) => show({ ...filters, q: q.trim(), owner: event.target.value })}>
          <option value="">Anybody</option>
          {staff.map((person) => (
            <option key={person.id} value={person.id}>
              {person.name}
            </option>
          ))}
          <option value={NO_OWNER}>Nobody yet</option>
        </select>
      </label>
      {active ? (
        <button
          type="button"
          className="gym-btn gym-btn--quiet"
          onClick={() => {
            setQ("");
            show(NO_FILTERS);
          }}
        >
          Clear filters
        </button>
      ) : null}
    </form>
  );
}
