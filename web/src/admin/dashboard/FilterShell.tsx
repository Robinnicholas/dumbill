"use client";

import { useRouter } from "next/navigation";
import { useOptimistic, useRef, useState, useTransition, type ReactNode } from "react";
import { METHOD_OPTIONS, SOURCE_OPTIONS } from "../../collections/fields.ts";
import { filtersToQuery, RANGES, type Filters, type RangeId } from "../../server/filters.ts";
import type { Day } from "../../lib/types.ts";
import { methodLabel, rangeLabel, sourceLabel } from "./labels.ts";

interface Choice {
  id: string;
  name: string;
}

interface Props {
  filters: Filters;
  today: Day;
  plans: Choice[];
  trainers: Choice[];
  /** The payment method only changes revenue, so it is offered only to roles that see revenue. */
  showMethod: boolean;
  children: ReactNode;
}

const DEFAULT_RANGE: RangeId = "30d";

/**
 * The dashboard's filters and everything they change. A choice goes into the URL, and the server
 * sends the page back with new numbers. Until then the old ones stay in place, dimmed.
 */
export function FilterShell({ filters: loaded, today, plans, trainers, showMethod, children }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [filters, showFilters] = useOptimistic(loaded);
  const [choosingDates, setChoosingDates] = useState(false);
  const bar = useRef<HTMLDivElement>(null);

  function apply(next: Filters) {
    const query = filtersToQuery(next);
    startTransition(() => {
      showFilters(next);
      router.push(query ? `/admin?${query}` : "/admin", { scroll: false });
    });
  }

  function set(key: "plan" | "trainer" | "source" | "method", value: string) {
    apply({ ...filters, [key]: value || undefined });
  }

  function pickRange(value: string) {
    setChoosingDates(value === "custom");
    // The server works out the days of a preset. Only its name goes into the URL.
    if (value !== "custom") apply({ ...filters, range: value as RangeId });
  }

  /** The button that was pressed goes away with its filter, so the keyboard moves to the filter itself. */
  function clear(name: string, next: Filters) {
    if (name === "range") setChoosingDates(false);
    apply(next);
    bar.current?.querySelector<HTMLSelectElement>(`select[name="${name}"]`)?.focus();
  }

  const custom = choosingDates || filters.range === "custom";
  const active = activeFilters(filters, plans, trainers);
  const unfiltered: Filters = { from: filters.from, to: filters.to, range: DEFAULT_RANGE };

  return (
    <>
      <div ref={bar} className="dash-filters gym-no-print" role="group" aria-label="Filters">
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
        <Select label="Lead source" name="source" value={filters.source ?? ""} onChange={(value) => set("source", value)}>
          <option value="">All sources</option>
          <Options list={SOURCE_OPTIONS} />
        </Select>
        {showMethod ? (
          <Select label="Payment method" name="method" value={filters.method ?? ""} onChange={(value) => set("method", value)}>
            <option value="">All methods</option>
            <Options list={METHOD_OPTIONS} />
          </Select>
        ) : null}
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
            <label className="gym-field">
              <span className="gym-label">From</span>
              <input className="gym-input" type="date" name="from" defaultValue={loaded.from} autoFocus={choosingDates} min="2000-01-01" max={today} required />
            </label>
            <label className="gym-field">
              <span className="gym-label">To</span>
              <input className="gym-input" type="date" name="to" defaultValue={loaded.to} min="2000-01-01" max={today} required />
            </label>
            <button type="submit" className="gym-btn">
              Show these dates
            </button>
          </form>
        ) : null}
      </div>

      {active.length > 0 ? (
        <ul className="gym-chips dash-active" aria-label="Active filters">
          {active.map(({ name, text, cleared }) => (
            <li key={name}>
              <button type="button" className="gym-chip dash-chip" onClick={() => clear(name, cleared)}>
                {text}
                <svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
                  <path d="M2 2l8 8M10 2l-8 8" />
                </svg>
                <span className="visually-hidden">. Remove this filter</span>
              </button>
            </li>
          ))}
          {active.length > 1 ? (
            <li>
              <button type="button" className="gym-btn gym-btn--quiet gym-btn--small" onClick={() => clear("range", unfiltered)}>
                Clear all filters
              </button>
            </li>
          ) : null}
        </ul>
      ) : null}
      <p className="dash-status" role="status">
        {pending ? "Updating the numbers…" : ""}
      </p>

      <div className="dash-body" aria-busy={pending}>
        {children}
      </div>
    </>
  );
}

/** Every chosen filter in words, each with the filters that are left once it is removed. */
function activeFilters(filters: Filters, plans: Choice[], trainers: Choice[]) {
  const named = (list: Choice[], id: string) => list.find((choice) => choice.id === id)?.name ?? "not found";
  const active: { name: string; text: string; cleared: Filters }[] = [];
  const { range, plan, trainer, source, method } = filters;
  if (range !== DEFAULT_RANGE) active.push({ name: "range", text: rangeLabel(filters), cleared: { ...filters, range: DEFAULT_RANGE } });
  if (plan) active.push({ name: "plan", text: `Plan: ${named(plans, plan)}`, cleared: { ...filters, plan: undefined } });
  if (trainer) active.push({ name: "trainer", text: `Trainer: ${named(trainers, trainer)}`, cleared: { ...filters, trainer: undefined } });
  if (source) active.push({ name: "source", text: `Lead source: ${sourceLabel(source)}`, cleared: { ...filters, source: undefined } });
  if (method) active.push({ name: "method", text: `Payment method: ${methodLabel(method)}`, cleared: { ...filters, method: undefined } });
  return active;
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
    <label className="gym-field">
      <span className="gym-label">{label}</span>
      <select className="gym-select" name={name} value={value} onChange={(event) => onChange(event.target.value)}>
        {children}
      </select>
    </label>
  );
}

function Options({ list }: { list: { label: string; value: string }[] }) {
  return list.map((option) => (
    <option key={option.value} value={option.value}>
      {option.label}
    </option>
  ));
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
