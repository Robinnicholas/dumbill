"use client";

import { useState, type KeyboardEvent } from "react";
import { WEEK, weekdayName } from "../../lib/dates.ts";
import type { Weekday } from "../../lib/types.ts";
import { count, plural } from "../ui/format.ts";
import { tipPosition } from "./ColumnChart.tsx";
import { hourText } from "./labels.ts";
import { useWidth } from "./useWidth.ts";

interface Props {
  hours: { weekday: Weekday; hour: number; visits: number }[];
}

const LEFT = 40;
const TOP = 20;
const ROW = 28;
const LEVELS = 6;

/** Check-ins by weekday and hour. Darker (lighter in the dark theme) is busier; the numbers are in the cells or the table. */
export function BusyHours({ hours }: Props) {
  const [ref, width] = useWidth<HTMLDivElement>(640);
  const [active, setActive] = useState<{ row: number; column: number } | null>(null);
  const [stop, setStop] = useState({ row: 0, column: 0 });

  const first = Math.min(...hours.map((h) => h.hour));
  const last = Math.max(...hours.map((h) => h.hour));
  const columns = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const visits = new Map(hours.map((h) => [`${h.weekday}:${h.hour}`, h.visits]));
  const visitsAt = (row: number, column: number) => visits.get(`${WEEK[row]}:${columns[column]}`) ?? 0;
  const busiest = Math.max(...hours.map((h) => h.visits));

  const cell = (width - LEFT) / columns.length;
  const showNumbers = cell >= 10 + 7 * String(busiest).length;
  const every = Math.max(1, Math.ceil(44 / cell));
  const current = { row: stop.row, column: Math.min(stop.column, columns.length - 1) };
  const title = (row: number, column: number) => `${weekdayName(WEEK[row])}, ${hourText(columns[column])} to ${hourText(columns[column] + 1)}`;

  function onKeyDown(event: KeyboardEvent<SVGSVGElement>) {
    const moves: Record<string, [number, number]> = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    const row = Math.max(0, Math.min(WEEK.length - 1, current.row + move[0]));
    const column = Math.max(0, Math.min(columns.length - 1, current.column + move[1]));
    setStop({ row, column });
    event.currentTarget.querySelector<SVGElement>(`[data-cell="${row}:${column}"]`)?.focus();
  }

  return (
    <>
      <div ref={ref} className="dash-plot">
        <svg
          viewBox={`0 0 ${width} ${TOP + ROW * WEEK.length}`}
          height={TOP + ROW * WEEK.length}
          role="group"
          aria-label="Check-ins by weekday and hour. Use the arrow keys to move between hours."
          onKeyDown={onKeyDown}
          onPointerLeave={() => setActive(null)}
        >
          {columns.map((hour, column) =>
            column % every === 0 ? (
              <text key={hour} className="dash-tick" x={LEFT + cell * (column + 0.5)} y={12} textAnchor="middle" aria-hidden>
                {hourText(hour)}
              </text>
            ) : null,
          )}
          {WEEK.map((weekday, row) => (
            <g key={weekday}>
              <text className="dash-tick" x={0} y={TOP + ROW * (row + 0.5)} dy="0.32em" aria-hidden>
                {weekdayName(weekday)}
              </text>
              {columns.map((hour, column) => {
                const value = visitsAt(row, column);
                const level = Math.ceil((value / busiest) * LEVELS);
                const x = LEFT + cell * column;
                return (
                  <g
                    key={hour}
                    role="img"
                    aria-label={`${title(row, column)}: ${plural(value, "check-in")}`}
                    data-cell={`${row}:${column}`}
                    tabIndex={row === current.row && column === current.column ? 0 : -1}
                    className={`dash-cell dash-cell--${level}`}
                    onPointerEnter={() => setActive({ row, column })}
                    onPointerDown={() => setActive({ row, column })}
                    onFocus={() => {
                      setStop({ row, column });
                      setActive({ row, column });
                    }}
                    onBlur={() => setActive(null)}
                  >
                    <rect className="dash-hit" x={x} y={TOP + ROW * row} width={cell} height={ROW} />
                    <rect className="dash-cell__fill" x={x + 1} y={TOP + ROW * row + 1} width={Math.max(1, cell - 2)} height={ROW - 2} rx={3} />
                    {showNumbers && value > 0 ? (
                      <text x={x + cell / 2} y={TOP + ROW * (row + 0.5)} dy="0.34em" textAnchor="middle" aria-hidden>
                        {value}
                      </text>
                    ) : null}
                  </g>
                );
              })}
            </g>
          ))}
        </svg>
        {active ? (
          <div
            className="dash-tip"
            style={{ ...tipPosition(LEFT + cell * (active.column + 0.5), width), top: TOP + ROW * active.row }}
            aria-hidden
          >
            <p>{title(active.row, active.column)}</p>
            <strong>{plural(visitsAt(active.row, active.column), "check-in")}</strong>
          </div>
        ) : null}
      </div>

      <div className="dash-scale" aria-hidden>
        <span>Quieter</span>
        {Array.from({ length: LEVELS }, (_, i) => (
          <i key={i} className={`dash-cell--${i + 1}`} />
        ))}
        <span>Busier, up to {count(busiest)} check-ins</span>
      </div>

      <details className="dash-table">
        <summary>Show as a table</summary>
        <div className="gym-table-wrap dash-table__scroll" tabIndex={0} role="region" aria-label="Check-ins by weekday and hour, table">
          <table className="gym-table">
            <thead>
              <tr>
                <th scope="col">Hour from</th>
                {WEEK.map((weekday) => (
                  <th key={weekday} scope="col" className="is-number">
                    {weekdayName(weekday)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {columns.map((hour, column) => (
                <tr key={hour}>
                  <th scope="row">{hourText(hour)}</th>
                  {WEEK.map((weekday, row) => (
                    <td key={weekday} className="is-number">
                      {count(visitsAt(row, column))}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}
