import Link from "next/link";
import { count, percent } from "../ui/format.ts";

export interface Bar {
  key: string;
  label: string;
  value: number;
  /** The figure at the end of the row. */
  text: string;
  /** A second figure, smaller. */
  share?: string;
  /** How much of the value is highlighted: the leads that joined. */
  joined?: number;
  href?: string;
}

/** Ranked horizontal bars on one scale. Every row writes its figures out, so nothing depends on the bar or its colour. */
export function BarList({ bars }: { bars: Bar[] }) {
  const longest = Math.max(1, ...bars.map((bar) => bar.value));
  return (
    <ul className="dash-bars">
      {bars.map((bar) => {
        const row = (
          <>
            <span className="dash-bars__label">{bar.label}</span>
            <span className="dash-bars__plot">
              <svg className={bar.value > 0 ? "dash-bars__bar" : "dash-bars__bar dash-bars__bar--none"} style={{ width: share(Math.max(0, bar.value), longest) }} aria-hidden>
                <rect className="dash-bars__all" width="100%" height="100%" />
                {bar.joined ? <rect className="dash-bars__joined" width={share(bar.joined, bar.value)} height="100%" /> : null}
                {bar.joined && bar.joined < bar.value ? (
                  <line className="dash-bars__gap" x1={share(bar.joined, bar.value)} x2={share(bar.joined, bar.value)} y1="0" y2="100%" />
                ) : null}
              </svg>
            </span>
            <span className="dash-bars__text">
              <strong>{bar.text}</strong>
              {bar.share ? <span>{bar.share}</span> : null}
            </span>
          </>
        );
        return (
          <li key={bar.key}>
            {bar.href ? (
              <Link className="dash-bars__row" href={bar.href} prefetch={false}>
                {row}
              </Link>
            ) : (
              <div className="dash-bars__row">{row}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function share(part: number, whole: number): string {
  return `${(part / whole) * 100}%`;
}

/** "12 of 24 joined" and "50%", the two figures of a row about leads. */
export function joinedText(joined: number, leads: number): { text: string; share: string } {
  return { text: `${count(joined)} of ${count(leads)} joined`, share: percent(joined, leads) };
}
