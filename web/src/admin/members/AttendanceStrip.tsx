import { addDays, WEEK, weekdayName } from "../../lib/dates.ts";
import type { Day, Member } from "../../lib/types.ts";
import { shortDay } from "../ui/format.ts";
import { lastMondays, markOf, type Cover, type Mark } from "./attendance.ts";

const WEEKS = 12;

const WORDS: Record<Mark, string> = {
  came: "came",
  missed: "missed a planned day",
  rest: "rest day",
  away: "no visit",
  paused: "paused",
  none: "",
};

const KEY: [Mark, string][] = [
  ["came", "Came"],
  ["missed", "Missed a planned day"],
  ["rest", "Rest day"],
  ["paused", "Paused"],
];

const KEY_UNDER_18: [Mark, string][] = [
  ["came", "Came"],
  ["away", "No visit"],
];

/** The last twelve weeks, one column a week, planned days against visits. For a member under 18 only the visits. */
export function AttendanceStrip({ member, covers, today }: { member: Member; covers: Cover[]; today: Day }) {
  const mondays = lastMondays(today, WEEKS);
  return (
    <div className="gym-strip">
      <table>
        <caption className="visually-hidden">Visits in the last {WEEKS} weeks</caption>
        <thead className="visually-hidden">
          <tr>
            <th scope="col">Day</th>
            {mondays.map((monday) => (
              <th key={monday} scope="col">
                Week of {shortDay(monday)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {WEEK.map((weekday, row) => (
            <tr key={weekday}>
              <th scope="row" className={!member.under18 && member.trainingDays.includes(weekday) ? "is-planned" : undefined}>
                {weekdayName(weekday)}
              </th>
              {mondays.map((monday) => {
                const day = addDays(monday, row);
                const mark = markOf(member, covers, day, today);
                return (
                  <td key={monday} title={mark === "none" ? undefined : `${shortDay(day)}: ${WORDS[mark]}`}>
                    <span className={`gym-mark gym-mark--${mark}`} />
                    <span className="visually-hidden">{WORDS[mark]}</span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="gym-strip__key">
        {(member.under18 ? KEY_UNDER_18 : KEY).map(([mark, label]) => (
          <li key={mark}>
            <span className={`gym-mark gym-mark--${mark}`} />
            {label}
          </li>
        ))}
      </ul>
    </div>
  );
}
