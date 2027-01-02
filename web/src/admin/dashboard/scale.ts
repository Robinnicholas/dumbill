// The arithmetic behind the charts: round axis steps, stacking and the shape of a column.

/** Evenly spaced round numbers, zero among them: up to the first one past the highest value, and down to the last one before the lowest. */
export function ticksFor(lowest: number, highest: number): number[] {
  const rough = Math.max(1, (highest - lowest) / 4);
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? 10 * power;
  const ticks: number[] = [];
  for (let tick = Math.ceil(lowest / step) * step; tick < highest + step; tick += step) ticks.push(tick);
  return ticks.length > 1 ? ticks : [0, step];
}

interface Part {
  series: number;
  from: number;
  to: number;
  /** The outermost part on its side of the line. */
  last: boolean;
}

/** Puts positive values on top of each other above zero, and negative ones below it. */
export function stack(values: number[]): { parts: Part[]; top: number; bottom: number } {
  let top = 0;
  let bottom = 0;
  const parts: Part[] = [];
  values.forEach((value, series) => {
    if (value === 0) return;
    const from = value > 0 ? top : bottom;
    const to = from + value;
    if (value > 0) top = to;
    else bottom = to;
    parts.push({ series, from, to, last: false });
  });
  for (const part of parts) part.last = part.to === top || part.to === bottom;
  return { parts, top, bottom };
}

/**
 * One part of a column between two heights in pixels. Parts that touch leave a 2px gap, and only
 * the outer end is rounded. Works upwards and downwards.
 */
export function columnPath(x: number, from: number, to: number, width: number, last: boolean): string {
  const down = to > from ? 1 : -1;
  const length = Math.max(1, Math.abs(to - from) - (last ? 0 : 2));
  const end = from + down * length;
  const r = last ? Math.min(4, width / 2, length) : 0;
  return [
    `M${x} ${from}`,
    `V${end - down * r}`,
    `Q${x} ${end} ${x + r} ${end}`,
    `H${x + width - r}`,
    `Q${x + width} ${end} ${x + width} ${end - down * r}`,
    `V${from}`,
    "Z",
  ].join("");
}
