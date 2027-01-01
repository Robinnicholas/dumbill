"use client";

import { useState } from "react";
import { shortDay } from "@/lib/dates";
import type { LiftEntry, LiftName, Member } from "@/lib/types";
import { LIFT_NAMES } from "@/lib/workouts";

const W = 340;
const H = 168;
const LEFT = 34;
const RIGHT = 60;
const TOP = 14;
const BOTTOM = 24;

export function LiftChart({ lifts }: { lifts: Member["lifts"] }) {
  const names = (Object.keys(LIFT_NAMES) as LiftName[]).filter((n) => (lifts[n]?.length ?? 0) > 0);
  const [picked, setPicked] = useState<LiftName>("bench");

  if (names.length === 0) {
    return <p className="mt-2 text-steel">No lifts logged yet. The first finished workout starts the chart.</p>;
  }
  const name = names.includes(picked) ? picked : names[0];
  const entries = lifts[name] ?? [];
  const gain = entries[entries.length - 1].kg - entries[0].kg;

  return (
    <div className="mt-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Lift">
        {names.map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={n === name}
            onClick={() => setPicked(n)}
            className={`min-h-10 rounded-full border px-3.5 text-sm font-semibold ${
              n === name ? "border-ink bg-ink text-white" : "border-line bg-sheet text-steel hover:text-ink"
            }`}
          >
            {LIFT_NAMES[n]}
          </button>
        ))}
      </div>
      <p className="mt-4 text-[15px]">
        <strong>{entries[entries.length - 1].kg} kg</strong>
        {gain > 0 ? `, up ${gain} kg since ${shortDay(entries[0].day)}` : ` since ${shortDay(entries[0].day)}`}
      </p>
      <Plot key={name} entries={entries} label={LIFT_NAMES[name]} />
      <details className="mt-1 text-sm">
        <summary className="inline-flex min-h-10 items-center font-semibold text-steel">Show as a table</summary>
        <table className="w-full max-w-xs">
          <thead>
            <tr className="text-left text-steel">
              <th className="py-1 font-semibold">Day</th>
              <th className="py-1 text-right font-semibold">{LIFT_NAMES[name]}</th>
            </tr>
          </thead>
          <tbody>
            {entries.toReversed().map((e) => (
              <tr key={e.day} className="border-t border-line">
                <td className="py-1.5">{shortDay(e.day)}</td>
                <td className="py-1.5 text-right">{e.kg} kg</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

function niceStep(range: number): number {
  for (const step of [5, 10, 20, 50]) if (range / step <= 4) return step;
  return 100;
}

function Plot({ entries, label }: { entries: LiftEntry[]; label: string }) {
  const [hover, setHover] = useState<number | null>(null);

  let min = Infinity;
  let max = -Infinity;
  for (const e of entries) {
    if (e.kg < min) min = e.kg;
    if (e.kg > max) max = e.kg;
  }
  const step = niceStep(max - min || 5);
  const lo = Math.max(0, Math.floor(min / step) * step - (min % step === 0 ? step : 0));
  const hi = Math.ceil(max / step) * step + (max % step === 0 ? step : 0);
  const ticks = Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, i) => lo + i * step);

  const x = (i: number) =>
    entries.length === 1 ? (LEFT + W - RIGHT) / 2 : LEFT + (i * (W - LEFT - RIGHT)) / (entries.length - 1);
  const y = (kg: number) => TOP + ((hi - kg) / (hi - lo)) * (H - TOP - BOTTOM);
  const path = entries.map((e, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(e.kg).toFixed(1)}`).join("");
  const end = entries.length - 1;
  const at = hover ?? end;

  function track(event: React.PointerEvent<SVGSVGElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const px = ((event.clientX - box.left) / box.width) * W;
    const i = Math.round(((px - LEFT) / (W - LEFT - RIGHT)) * end);
    setHover(Math.min(end, Math.max(0, i)));
  }

  function key(event: React.KeyboardEvent) {
    if (event.key === "ArrowLeft") setHover(Math.max(0, at - 1));
    else if (event.key === "ArrowRight") setHover(Math.min(end, at + 1));
    else return;
    event.preventDefault();
  }

  // Keep the readout inside the plot near either edge.
  const tipX = Math.min(W - RIGHT - 8, Math.max(LEFT + 40, x(at)));

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="mt-2 w-full max-w-md touch-pan-y"
      role="img"
      tabIndex={0}
      aria-label={`${label}: ${entries[0].kg} kg on ${shortDay(entries[0].day)}, ${entries[end].kg} kg on ${shortDay(entries[end].day)}`}
      onPointerMove={track}
      onPointerLeave={() => setHover(null)}
      onKeyDown={key}
      onBlur={() => setHover(null)}
    >
      {ticks.map((t) => (
        <g key={t}>
          <line x1={LEFT} x2={W - RIGHT} y1={y(t)} y2={y(t)} stroke="var(--color-line)" strokeWidth="1" />
          <text x={LEFT - 8} y={y(t) + 3.5} textAnchor="end" fontSize="10.5" fill="var(--color-steel)">
            {t}
          </text>
        </g>
      ))}
      <path d={path} fill="none" stroke="var(--color-p20)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      <text x={LEFT} y={H - 6} fontSize="10.5" fill="var(--color-steel)">
        {shortDay(entries[0].day)}
      </text>
      {end > 0 ? (
        <text x={W - RIGHT} y={H - 6} textAnchor="end" fontSize="10.5" fill="var(--color-steel)">
          {shortDay(entries[end].day)}
        </text>
      ) : null}
      {hover !== null ? (
        <line x1={x(at)} x2={x(at)} y1={TOP} y2={H - BOTTOM} stroke="var(--color-steel)" strokeWidth="1" />
      ) : null}
      <circle cx={x(at)} cy={y(entries[at].kg)} r="5" fill="var(--color-p20)" stroke="var(--color-sheet)" strokeWidth="2" />
      {hover === null ? (
        <text x={x(end) + 9} y={y(entries[end].kg) + 4} fontSize="12" fontWeight="700" fill="var(--color-ink)">
          {entries[end].kg} kg
        </text>
      ) : (
        <g transform={`translate(${tipX} ${TOP - 2})`} pointerEvents="none">
          <rect x="-46" y="-10" width="92" height="20" rx="5" fill="var(--color-ink)" />
          <text textAnchor="middle" y="4" fontSize="10.5" fill="#fff">
            <tspan fontWeight="700">{entries[at].kg} kg</tspan> {shortDay(entries[at].day)}
          </text>
        </g>
      )}
    </svg>
  );
}
