import Link from "next/link";
import { diffDays, plural } from "../../lib/dates.ts";
import { longDay } from "../ui/format.ts";
import { listLink } from "../ui/links.ts";
import type { MemberPage } from "./loadMember.ts";
import { changeSinceFirst, readingsOf, type Reading } from "./measurements.ts";

/** Fewer points than this say no more as a line than the two numbers beside it. */
const ENOUGH_FOR_A_LINE = 3;

/** Weight and waist: where the member is now and how far that is from the start. Says "less", never "better". */
export function Measurements({ page: { measurements, member } }: { page: MemberPage }) {
  const weight = readingsOf(measurements, "weightKg");
  const waist = readingsOf(measurements, "waistCm");

  return (
    <>
      {measurements.length === 0 ? (
        <p className="gym-note">None so far.</p>
      ) : (
        <dl className="gym-facts">
          <Latest label="Weight" unit="kg" readings={weight} />
          <Latest label="Waist" unit="cm" readings={waist} />
        </dl>
      )}
      {weight.length >= ENOUGH_FOR_A_LINE ? <WeightLine readings={weight} /> : null}
      <div className="gym-row">
        <Link className="gym-link" href={`/admin/collections/measurements/create?member=${member.id}`}>
          Add a measurement
        </Link>
        {measurements.length > 0 ? (
          <Link className="gym-link" href={listLink("measurements", [["member", "equals", member.id]])}>
            {measurements.length === 1 ? "See the measurement" : `All ${measurements.length} measurements`}
          </Link>
        ) : null}
      </div>
    </>
  );
}

function Latest({ label, unit, readings }: { label: string; unit: string; readings: Reading[] }) {
  const last = readings.at(-1);
  if (!last) return null;
  const change = changeSinceFirst(readings);
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        {last.value} {unit}
      </dd>
      <dd className="gym-note">
        {change === null
          ? `Measured on ${longDay(last.day)}`
          : change === 0
            ? `Same as on ${longDay(readings[0].day)}`
            : `${Math.abs(change)} ${unit} ${change < 0 ? "less" : "more"} than on ${longDay(readings[0].day)}`}
      </dd>
    </div>
  );
}

const W = 360;
const H = 104;
const LEFT = 8;
const RIGHT = 64;
const TOP = 26;
const BOTTOM = 26;

/** Weight over time. Days are spaced as they passed, and the line uses the full height between the lowest and highest reading. */
function WeightLine({ readings }: { readings: Reading[] }) {
  const first = readings[0];
  const last = readings[readings.length - 1];
  const values = readings.map(({ value }) => value);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const days = Math.max(1, diffDays(last.day, first.day));
  const x = ({ day }: Reading) => LEFT + (diffDays(day, first.day) / days) * (W - LEFT - RIGHT);
  const y = ({ value }: Reading) => (high === low ? H / 2 : TOP + ((high - value) / (high - low)) * (H - TOP - BOTTOM));
  const line = readings.map((reading, i) => `${i ? "L" : "M"}${x(reading).toFixed(1)} ${y(reading).toFixed(1)}`).join("");

  return (
    <svg
      className="gym-line"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Weight from ${first.value} kg on ${longDay(first.day)} to ${last.value} kg on ${longDay(last.day)}, ${plural(readings.length, "reading")}`}
    >
      <line className="gym-line__base" x1={LEFT} x2={W - RIGHT} y1={H - 18} y2={H - 18} />
      <path className="gym-line__path" d={line} />
      {readings.map((reading, i) => (
        <g key={i} className="gym-line__point">
          <title>{`${longDay(reading.day)}: ${reading.value} kg`}</title>
          {/* Larger than the dot, so that it is easy to point at. */}
          <circle className="gym-line__target" cx={x(reading)} cy={y(reading)} r="14" />
          <circle className="gym-line__dot" cx={x(reading)} cy={y(reading)} r={i === readings.length - 1 ? 5 : 3.5} />
        </g>
      ))}
      <text className="gym-line__value" x={LEFT} y={y(first) - 11}>
        {first.value} kg
      </text>
      <text className="gym-line__value" x={x(last) + 11} y={y(last) + 4}>
        {last.value} kg
      </text>
      <text x={LEFT} y={H - 4}>
        {longDay(first.day)}
      </text>
      <text x={W - RIGHT} y={H - 4} textAnchor="end">
        {longDay(last.day)}
      </text>
    </svg>
  );
}
