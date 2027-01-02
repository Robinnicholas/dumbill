import { plateLabel, type PlateUnit, type Weight } from "../../lib/attention.ts";

const PLATE: Record<Weight, { fill: string; text: string }> = {
  10: { fill: "var(--gym-p10)", text: "#fff" },
  15: { fill: "var(--gym-p15)", text: "#17191c" },
  20: { fill: "var(--gym-p20)", text: "#fff" },
  25: { fill: "var(--gym-p25)", text: "#fff" },
};

/** A weight plate. The heavier it is, the sooner somebody should act. */
export function Plate({ weight, count, unit, small }: { weight: Weight; count: number; unit: PlateUnit; small?: boolean }) {
  const { fill, text } = PLATE[weight];
  return (
    <svg
      viewBox="0 0 60 60"
      className={small ? "gym-plate gym-plate--small" : "gym-plate"}
      role="img"
      aria-label={plateLabel(count, unit)}
    >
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
          <text x="30" y={small ? 45 : 44} textAnchor="middle" fill={text} fontSize={small ? 12 : 10} fontWeight="600">
            {unit}
          </text>
        </>
      )}
    </svg>
  );
}
