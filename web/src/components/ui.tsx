"use client";

import { useEffect, useId, useRef } from "react";
import { plateLabel, type PlateUnit, type Weight } from "@/lib/attention";
import { WEEK, weekdayName } from "@/lib/dates";
import type { Weekday } from "@/lib/types";

const BUTTON =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-[15px] font-semibold disabled:opacity-45";

export const button = {
  main: `${BUTTON} bg-ink text-white hover:bg-floor-2`,
  plain: `${BUTTON} border border-line bg-sheet text-ink hover:border-steel`,
  quiet: `${BUTTON} text-steel underline decoration-line underline-offset-4 hover:text-ink`,
};

export const input =
  "min-h-11 w-full rounded-lg border border-line bg-sheet px-3 text-base text-ink placeholder:text-steel/80";

const PLATE: Record<Weight, { fill: string; text: string }> = {
  10: { fill: "var(--color-p10)", text: "#fff" },
  15: { fill: "var(--color-p15)", text: "var(--color-ink)" },
  20: { fill: "var(--color-p20)", text: "#fff" },
  25: { fill: "var(--color-p25)", text: "#fff" },
};

/** A weight plate. The heavier it is, the sooner somebody should act. */
export function Plate({ weight, count, unit }: { weight: Weight; count: number; unit: PlateUnit }) {
  const { fill, text } = PLATE[weight];
  return (
    <svg viewBox="0 0 60 60" className="size-15 shrink-0" role="img" aria-label={plateLabel(count, unit)}>
      <circle cx="30" cy="30" r="30" fill={fill} />
      <circle cx="30" cy="30" r="25.5" fill="none" stroke={text} strokeOpacity="0.45" strokeWidth="1.25" />
      {unit === "due" ? (
        <text x="30" y="40" textAnchor="middle" fill={text} fontSize="28" fontWeight="800">
          ₹
        </text>
      ) : count === 0 ? (
        <text x="30" y="34" textAnchor="middle" fill={text} fontSize="13" fontWeight="800">
          Today
        </text>
      ) : (
        <>
          <text x="30" y="33" textAnchor="middle" fill={text} fontSize="21" fontWeight="800">
            {count}
          </text>
          <text x="30" y="44" textAnchor="middle" fill={text} fontSize="10" fontWeight="600">
            {unit}
          </text>
        </>
      )}
    </svg>
  );
}

export function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      className="sheet bg-sheet text-ink"
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="p-5 pb-7">
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 id={titleId} className="display text-xl">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mt-2 -mr-2 grid size-11 shrink-0 place-items-center rounded-lg text-steel hover:text-ink"
          >
            <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
              <path d="M4 4l12 12M16 4L4 16" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function DayPicker({
  value,
  onChange,
}: {
  value: Weekday[];
  onChange: (days: Weekday[]) => void;
}) {
  return (
    <div className="grid grid-cols-7 gap-1.5">
      {WEEK.map((day) => {
        const on = value.includes(day);
        return (
          <button
            key={day}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((d) => d !== day) : [...value, day])}
            className={`min-h-11 rounded-lg border text-sm font-semibold ${
              on ? "border-ink bg-ink text-white" : "border-line bg-sheet text-steel hover:border-steel"
            }`}
          >
            {weekdayName(day)}
          </button>
        );
      })}
    </div>
  );
}

export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { id: T; name: string; note?: string }[];
  onChange: (id: T) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-semibold">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            aria-pressed={value === o.id}
            onClick={() => onChange(o.id)}
            className={`min-h-11 rounded-lg border px-3.5 text-left text-[15px] font-semibold ${
              value === o.id ? "border-ink bg-ink text-white" : "border-line bg-sheet hover:border-steel"
            }`}
          >
            {o.name}
            {o.note ? <span className="ml-1.5 font-normal opacity-75">{o.note}</span> : null}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function Loading() {
  return (
    <p className="p-8 text-steel" role="status">
      Opening the register…
    </p>
  );
}
