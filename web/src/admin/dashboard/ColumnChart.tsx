"use client";

import Link from "next/link";
import { useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { columnPath, stack, ticksFor } from "./scale.ts";
import { useWidth } from "./useWidth.ts";

export type Tone = "new" | "renewal" | "other" | "lapsed";

export interface Series {
  label: string;
  tone: Tone;
  /** Drawn below the line instead of above it. */
  down?: boolean;
  /** The total of the period, in words, beside the name. */
  total: string;
  href?: string;
}

export interface Step {
  /** Under the axis: "3 Dec". */
  label: string;
  /** In the tooltip and the table: "Thu 3 Dec 2026". */
  title: string;
  /** One value per series. */
  values: number[];
  /** The list behind one value. */
  hrefFor?: (series: number) => string | undefined;
  /** The list behind the whole step. */
  href?: string;
}

interface Props {
  /** What the chart shows, for people who cannot see it. */
  name: string;
  series: Series[];
  steps: Step[];
  write: (value: number) => string;
  writeAxis: (value: number, largest: number) => string;
  /** Heading of a last column that adds the series up. Leave out when the sum means nothing. */
  totalLabel?: string;
}

const HEIGHT = 232;
const TOP = 22;
const LEFT = 46;
const AXIS = 24;
const WIDEST = 24;
const LABEL_ROOM = 52;
/** As wide as .dash-tip may get. */
const TIP_WIDTH = 190;

/**
 * Columns over time, stacked by series. The pointer or the arrow keys pick a step and show its
 * values; Enter or a click opens the records behind it. The same values are in the table below.
 */
export function ColumnChart({ name, series, steps, write, writeAxis, totalLabel }: Props) {
  const [ref, width] = useWidth<HTMLDivElement>(640);
  const [active, setActive] = useState<number | null>(null);
  // One step at a time is in the tab order; the arrow keys move between them.
  const [stop, setStop] = useState(0);
  const firstTap = useRef(false);

  const plotted = steps.map((step) => step.values.map((value, i) => (series[i].down ? -value : value)));
  const stacks = plotted.map(stack);
  const highest = Math.max(...stacks.map((s) => s.top));
  const lowest = Math.min(...stacks.map((s) => s.bottom));
  const ticks = ticksFor(lowest, highest);
  const [floor, ceiling] = [Math.min(lowest, ticks[0]), ticks[ticks.length - 1]];
  const bottom = lowest < 0 ? HEIGHT - 16 : HEIGHT;
  const y = (value: number) => TOP + ((ceiling - value) / (ceiling - floor)) * (bottom - TOP);

  const band = (width - LEFT) / steps.length;
  const thickness = Math.max(2, Math.min(WIDEST, band * 0.68));
  const every = Math.max(1, Math.ceil(LABEL_ROOM / band));
  const largest = Math.max(Math.abs(floor), ceiling);
  const peak = stacks.findIndex((s) => s.top === highest);
  // Below the line is either a second series, counted in plain numbers, or money given back, written with a minus.
  const twoSided = series.some((s) => s.down);
  const peakText = peak >= 0 ? write(totalLabel ? totalOf(steps[peak]) : highest) : "";
  const trough = lowest < 0 ? stacks.findIndex((s) => s.bottom === lowest) : -1;
  const troughText = write(twoSided ? -lowest : lowest);
  const current = Math.min(stop, steps.length - 1);

  function moveTo(index: number, event: KeyboardEvent<SVGSVGElement>) {
    event.preventDefault();
    const next = Math.max(0, Math.min(steps.length - 1, index));
    setStop(next);
    event.currentTarget.querySelector<SVGElement>(`[data-step="${next}"]`)?.focus();
  }

  function onKeyDown(event: KeyboardEvent<SVGSVGElement>) {
    if (event.key === "ArrowRight") moveTo(current + 1, event);
    else if (event.key === "ArrowLeft") moveTo(current - 1, event);
    else if (event.key === "Home") moveTo(0, event);
    else if (event.key === "End") moveTo(steps.length - 1, event);
    else if (event.key === "Escape") setActive(null);
  }

  function stepAt(event: PointerEvent<SVGSVGElement>): number | null {
    const x = event.clientX - event.currentTarget.getBoundingClientRect().left - LEFT;
    const index = Math.floor(x / band);
    return index >= 0 && index < steps.length ? index : null;
  }

  // A finger cannot hover: the first tap on a step shows its values, the next one opens its records.
  function onPointerDown(event: PointerEvent<SVGSVGElement>) {
    const index = stepAt(event);
    firstTap.current = event.pointerType === "touch" && index !== active;
    setActive(index);
  }

  function onClickCapture(event: MouseEvent<SVGSVGElement>) {
    if (!firstTap.current) return;
    firstTap.current = false;
    event.preventDefault();
    event.stopPropagation();
  }

  const describe = (step: Step) =>
    `${step.title}: ${series.map((s, i) => `${s.label} ${write(step.values[i])}`).join(", ")}${
      totalLabel ? `, ${totalLabel} ${write(totalOf(step))}` : ""
    }`;
  const middle = (index: number) => LEFT + band * (index + 0.5);

  return (
    <>
      <ul className="dash-legend">
        {series.map((s) => (
          <li key={s.label}>
            <i className={`dash-key dash-key--${s.tone}`} aria-hidden />
            {s.href ? (
              <Link href={s.href} prefetch={false}>
                {s.label} <strong>{s.total}</strong>
              </Link>
            ) : (
              <span>
                {s.label} <strong>{s.total}</strong>
              </span>
            )}
          </li>
        ))}
      </ul>

      <div ref={ref} className="dash-plot">
        <svg
          viewBox={`0 0 ${width} ${HEIGHT + AXIS}`}
          height={HEIGHT + AXIS}
          role="group"
          aria-label={`${name}. Use the arrow keys to move between steps.`}
          onKeyDown={onKeyDown}
          onPointerDown={onPointerDown}
          onPointerMove={(event) => event.pointerType !== "touch" && setActive(stepAt(event))}
          onPointerLeave={(event) => event.pointerType !== "touch" && setActive(null)}
          onClickCapture={onClickCapture}
        >
          {ticks.map((tick) => (
            <g key={tick} aria-hidden>
              <line className={tick === 0 ? "dash-axis" : "dash-grid"} x1={LEFT} x2={width} y1={y(tick)} y2={y(tick)} />
              <text className="dash-tick" x={LEFT - 8} y={y(tick)} dy="0.32em" textAnchor="end">
                {writeAxis(twoSided ? Math.abs(tick) : tick, largest)}
              </text>
            </g>
          ))}
          {active !== null ? (
            <rect className="dash-hover" x={LEFT + band * active} width={band} y={TOP - 4} height={bottom - TOP + 8} />
          ) : null}

          {steps.map((step, index) => (
            <g key={step.title}>
              <StepTarget
                step={step}
                label={describe(step)}
                index={index}
                tabbable={index === current}
                onFocus={() => {
                  setStop(index);
                  setActive(index);
                }}
                onBlur={() => setActive(null)}
              >
                <rect className="dash-hit" x={LEFT + band * index} width={band} y={TOP - 4} height={bottom - TOP + 8} />
              </StepTarget>
              {stacks[index].parts.map((part) => {
                const [from, to] = [y(part.from), y(part.to)];
                const path = (
                  <path
                    className={`dash-fill--${series[part.series].tone}`}
                    d={columnPath(middle(index) - thickness / 2, from, to, thickness, part.last)}
                  />
                );
                const href = step.hrefFor?.(part.series);
                return href ? (
                  // The step itself is the keyboard target. Clicking a colour goes straight to that part.
                  <Link key={part.series} href={href} prefetch={false} tabIndex={-1} aria-hidden>
                    {path}
                  </Link>
                ) : (
                  <g key={part.series} className="dash-quiet">
                    {path}
                  </g>
                );
              })}
            </g>
          ))}

          {highest > 0 ? (
            <text className="dash-value" {...edgeAware(middle(peak), width, peakText)} y={y(highest) - 6} aria-hidden>
              {peakText}
            </text>
          ) : null}
          {trough >= 0 ? (
            <text className="dash-value" {...edgeAware(middle(trough), width, troughText)} y={y(lowest) + 14} aria-hidden>
              {troughText}
            </text>
          ) : null}
          {steps.map((step, index) =>
            index % every === 0 && middle(index) + LABEL_ROOM / 2 <= width + 8 ? (
              <text key={step.title} className="dash-tick" x={middle(index)} y={HEIGHT + 17} textAnchor="middle" aria-hidden>
                {step.label}
              </text>
            ) : null,
          )}
        </svg>

        {active !== null ? (
          <div className="dash-tip" style={tipPosition(middle(active), width)} aria-hidden>
            <p>{steps[active].title}</p>
            <dl>
              {series.map((s, i) => (
                <div key={s.label}>
                  <dt>
                    <i className={`dash-line dash-key--${s.tone}`} />
                    {s.label}
                  </dt>
                  <dd>{write(steps[active].values[i])}</dd>
                </div>
              ))}
              {totalLabel ? (
                <div>
                  <dt>{totalLabel}</dt>
                  <dd>{write(totalOf(steps[active]))}</dd>
                </div>
              ) : null}
            </dl>
          </div>
        ) : null}
      </div>

      <details className="dash-table">
        <summary>Show as a table</summary>
        <div className="gym-table-wrap dash-table__scroll" tabIndex={0} role="region" aria-label={`${name}, table`}>
          <table className="gym-table">
            <thead>
              <tr>
                <th scope="col">Period</th>
                {series.map((s) => (
                  <th key={s.label} scope="col" className="is-number">
                    {s.label}
                  </th>
                ))}
                {totalLabel ? (
                  <th scope="col" className="is-number">
                    {totalLabel}
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {steps.map((step) => (
                <tr key={step.title}>
                  <th scope="row">{step.title}</th>
                  {step.values.map((value, i) => (
                    <td key={series[i].label} className="is-number">
                      {write(value)}
                    </td>
                  ))}
                  {totalLabel ? <td className="is-number">{write(totalOf(step))}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}

function totalOf(step: Step): number {
  return step.values.reduce((total, value) => total + value, 0);
}

/** The full-height area of one step: a link when there is a list behind it, otherwise something to focus. */
function StepTarget({ step, label, index, tabbable, children, ...events }: {
  step: Step;
  label: string;
  index: number;
  tabbable: boolean;
  onFocus: () => void;
  onBlur: () => void;
  children: ReactNode;
}) {
  const shared = { "aria-label": label, "data-step": index, tabIndex: tabbable ? 0 : -1, className: "dash-step", ...events };
  return step.href ? (
    <Link href={step.href} prefetch={false} {...shared}>
      {children}
    </Link>
  ) : (
    <g role="img" {...shared}>
      {children}
    </g>
  );
}

/** Keeps a label above a column inside the chart when the column is at either end. */
function edgeAware(x: number, width: number, text: string): { x: number; textAnchor: "start" | "middle" | "end" } {
  const half = text.length * 4;
  if (x > width - half) return { x: width, textAnchor: "end" };
  if (x < LEFT + half) return { x: LEFT + 2, textAnchor: "start" };
  return { x, textAnchor: "middle" };
}

/** Beside the pointer, on the side with more room, and never past the edge of the chart. */
export function tipPosition(x: number, width: number): { left: number } | { right: number } {
  const furthest = Math.max(0, width - TIP_WIDTH);
  return x < width / 2 ? { left: Math.min(x + 14, furthest) } : { right: Math.min(width - x + 14, furthest) };
}
