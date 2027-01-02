"use client";

import { useId } from "react";

interface Props<T extends string> {
  label: string;
  options: { value: T; label: string; note?: string }[];
  value: T | null;
  onChange: (value: T) => void;
}

/** One choice out of a few, as buttons. Nothing is chosen until somebody chooses it. */
export function Choice<T extends string>({ label, options, value, onChange }: Props<T>) {
  const id = useId();
  return (
    <div className="gym-field">
      <span id={id} className="gym-label">
        {label}
      </span>
      <div className="gym-chips" role="group" aria-labelledby={id}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            className="gym-chip"
            aria-pressed={option.value === value}
            onClick={() => onChange(option.value)}
          >
            {option.label} {option.note ? <span className="gym-chip__count">{option.note}</span> : null}
          </button>
        ))}
      </div>
    </div>
  );
}
