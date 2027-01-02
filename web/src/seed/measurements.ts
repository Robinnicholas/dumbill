import { diffDays } from "../lib/dates.ts";
import { later } from "./clock.ts";
import type { Random } from "./random.ts";
import type { MeasurementRecord, MemberRecord } from "./records.ts";

type Body = [kg: number, cm: number];

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Weight and waist taken after training, on up to `times` visits spread evenly over the membership. */
export function measure(record: MemberRecord, from: Body, to: Body, times: number, rng: Random): MeasurementRecord[] {
  const { visits } = record;
  const gap = Math.max(1, Math.floor((visits.length - 1) / (times - 1)));
  const chosen = visits.filter((_, i) => i % gap === 0).slice(0, times);
  const whole = Math.max(1, diffDays(chosen[chosen.length - 1].day, chosen[0].day));
  return chosen.map(({ day, at }, i) => {
    const done = diffDays(day, chosen[0].day) / whole;
    const wobble = i === 0 || i === chosen.length - 1 ? 0 : rng.next() - 0.5;
    return {
      id: rng.uuid(),
      day,
      weightKg: round1(from[0] + (to[0] - from[0]) * done + wobble),
      waistCm: Math.round(from[1] + (to[1] - from[1]) * done + wobble),
      at: later(at, 12),
    };
  });
}

/** Some adults are measured when they start and every few weeks. Most results move slowly, and not always down. */
export function measureSome(record: MemberRecord, rng: Random): MeasurementRecord[] {
  if (record.under18 || record.visits.length < 12 || !rng.chance(0.38)) return [];
  const kg = round1(54 + rng.next() * 42);
  const cm = Math.round(kg * 0.72 + 30 + rng.whole(-4, 4));
  const months = diffDays(record.visits[record.visits.length - 1].day, record.visits[0].day) / 30;
  const change = (rng.next() * 1.6 - 1.25) * Math.min(months, 6);
  return measure(record, [kg, cm], [round1(kg + change), Math.round(cm + change * 1.1)], rng.whole(2, 5), rng);
}
