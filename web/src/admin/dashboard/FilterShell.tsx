"use client";

import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition, type ReactNode } from "react";
import { filtersToQuery, RANGES, type Filters, type RangeId } from "../../server/filters.ts";
import type { Day } from "../../lib/types.ts";
import { BUTTON } from "../ui/button.ts";

interface Choice {
  id: string;
  name: string;
}

interface Props {
  filters: Filters;
  today: Day;
  plans: Choice[];
  trainers: Choice[];
  children: ReactNode;
}

/**
 * The dashboard's filters and everything they change. A choice goes into the URL, and the server
 * sends the page back with new numbers. Until then the old ones stay in place, dimmed.
 */
export function FilterShell({ filters: loaded, today, plans, trainers, children }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [filters, showFilters] = useOptimistic(loaded);
  const [choosingDates, setChoosingDates] = useState(false);

  function apply(next: Filters) {
    const query = filtersToQuery(next);
    startTransition(() => {
      showFilters(next);
      router.push(query ? `/admin?${query}` : "/admin", { scroll: false });
    });
  }

  function set(key: "plan" | "trainer", value: string) {
    apply({ ...filters, [key]: value || undefined });
  }

  function pickRange(value: string) {
    setChoosingDates(value === "custom");
    // The server works out the days of a preset. Only its name goes into the URL.
    if (value !== "custom") apply({ ...filters, range: value as RangeId });
  }

  const custom = choosingDates || filters.range === "custom";

  return (
    <>
      <div className="dash-filters" role="group" aria-label="Filters">
        <Select label="Period" name="range" value={custom ? "custom" : filters.range} onChange={pickRange}>
          {RANGES.map((range) => (
            <option key={range.id} value={range.id}>
              {range.label}
            </option>
          ))}
          <option value="custom">Choose dates</option>
        </Select>
        <Select label="Plan" name="plan" value={filters.plan ?? ""} onChange={(value) => set("plan", value)}>
          <option value="">All plans</option>
          <Choices list={plans} chosen={filters.plan} />
        </Select>
        <Select label="Trainer" name="trainer" value={filters.trainer ?? ""} onChange={(value) => set("trainer", value)}>
          <option value="">All trainers</option>
          <Choices list={trainers} chosen={filters.trainer} />
        </Select>
        {custom ? (
          <form
            className="dash-dates"
            // A new period from the server starts the two fields afresh.
            key={`${loaded.from}:${loaded.to}`}
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              setChoosingDates(false);
              apply({ ...filters, range: "custom", from: String(data.get("from")), to: String(data.get("to")) });
            }}
          >
            <label>
              From
              <input className="gym-input" type="date" name="from" defaultValue={loaded.from} autoFocus={choosingDates} min="2000-01-01" max={today} required />
            </label>
            <label>
              To
              <input className="gym-input" type="date" name="to" defaultValue={loaded.to} min="2000-01-01" max={today} required />
            </label>
            <button type="submit" className={BUTTON}>
              Show
            </button>
          </form>
        ) : null}
      </div>

      <p className="visually-hidden" role="status">
        {pending ? "Updating the numbers…" : ""}
      </p>

      <div className="dash-body" aria-busy={pending}>
        {children}
      </div>
    </>
  );
}

interface SelectProps {
  label: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}

function Select({ label, name, value, onChange, children }: SelectProps) {
  return (
    <select className="gym-select" aria-label={label} name={name} value={value} onChange={(event) => onChange(event.target.value)}>
      {children}
    </select>
  );
}

/** Plans or trainers by name. An old link can name one that is gone; it stays visible so it can be cleared. */
function Choices({ list, chosen }: { list: Choice[]; chosen?: string }) {
  const missing = chosen && !list.some((choice) => choice.id === chosen);
  return (
    <>
      {list.map((choice) => (
        <option key={choice.id} value={choice.id}>
          {choice.name}
        </option>
      ))}
      {missing ? <option value={chosen}>Not found</option> : null}
    </>
  );
}
