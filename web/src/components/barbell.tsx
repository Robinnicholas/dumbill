import { gym } from "@/config/gym";

const SLOT = 21;
const START = 30;

const COLOURS = ["var(--color-p10)", "var(--color-p20)", "var(--color-p15)"];

/** One plate goes on for every week on routine. */
export function Barbell({ weeks }: { weeks: number }) {
  const slots = gym.rewards[gym.rewards.length - 1].weeks;
  const width = START + slots * SLOT + 16;
  const loaded = Math.min(weeks, slots);
  const groups = gym.rewards.map((r) => r.weeks);

  return (
    <svg viewBox={`0 0 ${width} 92`} className="w-full" role="img" aria-label={`${weeks} weeks on routine`}>
      <rect x="0" y="36" width={width} height="8" rx="2" fill="#8d9599" />
      <rect x="16" y="26" width="8" height="28" rx="2" fill="#b9c0c3" />
      {Array.from({ length: slots }, (_, i) => {
        const group = groups.findIndex((g) => i < g);
        const x = START + i * SLOT;
        return i < loaded ? (
          <rect key={i} className="load-plate" x={x} y="6" width={SLOT - 4} height="68" rx="4" fill={COLOURS[group % COLOURS.length]} />
        ) : (
          <rect key={i} x={x + 0.75} y="6.75" width={SLOT - 5.5} height="66.5" rx="4" fill="none" stroke="#6b7378" strokeWidth="1.5" />
        );
      })}
      {groups.map((g) => (
        <text key={g} x={START + g * SLOT - SLOT / 2 - 2} y="89" textAnchor="middle" fontSize="12" fontWeight="700" fill="#fff">
          {g}
        </text>
      ))}
    </svg>
  );
}
