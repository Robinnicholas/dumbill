import { Link } from "@payloadcms/ui";

export interface Bar {
  key: string;
  label: string;
  value: number;
  /** The figure at the end of the row. */
  text: string;
  /** A second figure, after it. */
  share: string;
  href: string;
}

/** Horizontal bars on one scale. Every row writes its figures out, so nothing depends on the bar. */
export function BarList({ bars }: { bars: Bar[] }) {
  const longest = Math.max(1, ...bars.map((bar) => bar.value));
  return (
    <ul className="dash-bars">
      {bars.map(({ key, label, value, text, share, href }) => (
        <li key={key}>
          <Link href={href} prefetch={false}>
            <span>{label}</span>
            <span aria-hidden>
              <span className="dash-bars__bar" style={{ width: `${(value / longest) * 100}%` }} />
            </span>
            <span className="dash-bars__text">
              {text} <span className="gym-note">{share}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
