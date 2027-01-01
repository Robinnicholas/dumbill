import { addDays, shortDay, WEEK, weekdayName, weekdayOf, weekStart } from "@/lib/dates";
import type { Day, Member } from "@/lib/types";

const WEEKS = 8;

type Cell = "came" | "missed" | "rest" | "paused" | "none";

const WORDS: Record<Cell, string> = {
  came: "came",
  missed: "missed a planned day",
  rest: "rest day",
  paused: "paused",
  none: "",
};

function cellFor(member: Member, day: Day, today: Day): Cell {
  if (member.visits.includes(day)) return "came";
  if (day >= today || day < member.startedOn) return "none";
  if (member.pauses.some((p) => p.from <= day && day <= p.until)) return "paused";
  return member.trainingDays.includes(weekdayOf(day)) ? "missed" : "rest";
}

function Mark({ cell }: { cell: Cell }) {
  return (
    <svg viewBox="0 0 24 24" className="size-6" aria-hidden>
      {cell === "came" ? <circle cx="12" cy="12" r="9" fill="var(--color-ink)" /> : null}
      {cell === "missed" ? (
        <circle cx="12" cy="12" r="8" fill="none" stroke="var(--color-p25)" strokeWidth="2.25" />
      ) : null}
      {cell === "rest" ? <circle cx="12" cy="12" r="2" fill="#a9b0b2" /> : null}
      {cell === "paused" ? <path d="M7 12h10" stroke="#8a9295" strokeWidth="2.25" strokeLinecap="round" /> : null}
    </svg>
  );
}

/** Eight weeks of planned days against real visits. */
export function AttendanceGrid({ member, today }: { member: Member; today: Day }) {
  const first = addDays(weekStart(today), -7 * (WEEKS - 1));
  const mondays = Array.from({ length: WEEKS }, (_, i) => addDays(first, i * 7));

  return (
    <div className="mt-3">
      <table className="border-separate border-spacing-x-1.5 border-spacing-y-0.5">
        <caption className="sr-only">Visits in the last {WEEKS} weeks</caption>
        <thead className="sr-only">
          <tr>
            <th scope="col">Day</th>
            {mondays.map((m) => (
              <th key={m} scope="col">
                Week of {shortDay(m)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {WEEK.map((weekday, row) => (
            <tr key={weekday}>
              <th
                scope="row"
                className={`pr-2 text-left text-sm ${
                  member.trainingDays.includes(weekday) ? "font-bold" : "font-normal text-steel"
                }`}
              >
                {weekdayName(weekday)}
              </th>
              {mondays.map((monday) => {
                const day = addDays(monday, row);
                const cell = cellFor(member, day, today);
                return (
                  <td key={monday} title={cell === "none" ? undefined : `${shortDay(day)}: ${WORDS[cell]}`}>
                    <Mark cell={cell} />
                    <span className="sr-only">{WORDS[cell]}</span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-steel">
        {(["came", "missed", "rest", "paused"] as const).map((cell) => (
          <li key={cell} className="flex items-center gap-1.5">
            <Mark cell={cell} />
            {cell === "came" ? "Came" : cell === "missed" ? "Missed a planned day" : cell === "rest" ? "Rest day" : "Paused"}
          </li>
        ))}
      </ul>
    </div>
  );
}
