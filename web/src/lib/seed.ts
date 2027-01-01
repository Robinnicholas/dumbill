import { gym } from "../config/gym.ts";
import { addDays, weekdayOf, weekStart } from "./dates.ts";
import type {
  Contact,
  Day,
  Enquiry,
  GymState,
  LiftEntry,
  Measurement,
  Member,
  Pause,
} from "./types.ts";

// Invented people. Phone numbers start with 5, which no Indian mobile does,
// so nothing here can reach a real person.

interface Recipe {
  name: string;
  /** Position in the config lists, so renaming a plan or trainer never breaks the demo. */
  trainer: number;
  /** Full weeks since joining. */
  weeks: number;
  /** Training days, as "how many days ago", so each story holds on any date. */
  ago: number[];
  /** Days since the last visit. 0 means today, with the time in `time`. */
  last: number;
  time?: string;
  skip?: number[];
  plan?: number;
  endsIn: number;
  due?: number;
  under18?: boolean;
  pauses?: { from: number; until: number }[];
  contacts?: (Omit<Contact, "day"> & { ago: number })[];
  given?: number[];
  base?: [bench: number, squat: number, deadlift: number];
  body?: { height: number; from: [number, number]; to: [number, number] };
}

const RECIPES: Recipe[] = [
  {
    name: "Arjun N", trainer: 0, weeks: 7, ago: [0, 2, 4], last: 2, plan: 1, endsIn: 41,
    given: [4], base: [40, 50, 60], body: { height: 174, from: [82.4, 96], to: [80.1, 91] },
  },
  { name: "Divya R", trainer: 1, weeks: 9, ago: [0, 2, 4], last: 4, endsIn: 19, given: [4, 8], base: [20, 30, 40] },
  { name: "Farhan S", trainer: 0, weeks: 11, ago: [1, 3, 5], last: 8, plan: 1, endsIn: 12, given: [4, 8], base: [45, 60, 80] },
  {
    name: "Sneha P", trainer: 1, weeks: 10, ago: [2, 5], last: 12, plan: 1, endsIn: 23, given: [4, 8], base: [17.5, 30, 40],
    contacts: [{ ago: 8, kind: "missed", channel: "message" }, { ago: 5, kind: "week", channel: "message" }],
  },
  {
    name: "Karthik V", trainer: 0, weeks: 14, ago: [1, 3], last: 24, plan: 2, endsIn: 262, given: [4, 8], base: [50, 70, 90],
    contacts: [
      { ago: 20, kind: "missed", channel: "message" },
      { ago: 16, kind: "week", channel: "message" },
      { ago: 13, kind: "call", channel: "call" },
    ],
  },
  { name: "Joseph M", trainer: 0, weeks: 12, ago: [0, 3, 5], last: 3, plan: 1, endsIn: 33, given: [4, 8, 12], base: [55, 75, 95] },
  { name: "Ritu A", trainer: 1, weeks: 6, ago: [0, 2, 5], last: 2, endsIn: 15, given: [4], base: [15, 25, 35] },
  { name: "Sameer K", trainer: 0, weeks: 5, ago: [0, 4], last: 4, endsIn: 21, given: [4], base: [35, 45, 60] },
  { name: "Nandini B", trainer: 1, weeks: 8, ago: [0, 3], last: 3, plan: 1, endsIn: 30, given: [4, 8], base: [15, 27.5, 37.5] },
  {
    name: "Lakshmi T", trainer: 1, weeks: 9, ago: [1, 3, 5], last: 10, plan: 1, endsIn: 48, given: [4, 8], base: [17.5, 30, 40],
    pauses: [{ from: 9, until: -5 }],
  },
  { name: "Nikhil D", trainer: 0, weeks: 4, ago: [1, 3, 5], last: 10, endsIn: 17, under18: true },
  { name: "Priya G", trainer: 1, weeks: 8, ago: [1, 3, 5], last: 1, endsIn: 3, given: [4], base: [17.5, 32.5, 42.5] },
  { name: "Imran H", trainer: 0, weeks: 4, ago: [1, 4, 6], last: 1, endsIn: -2, given: [4], base: [42.5, 55, 70] },
  { name: "Anjali C", trainer: 1, weeks: 2, ago: [0, 2, 4], last: 0, time: "06:40", endsIn: 16, due: 500, base: [12.5, 20, 30] },
  {
    name: "Deepa L", trainer: 1, weeks: 12, ago: [0, 1, 3], last: 0, time: "06:12", plan: 2, endsIn: 281, given: [4, 8], base: [20, 40, 50],
  },
  {
    name: "Vivek J", trainer: 0, weeks: 9, ago: [0, 2, 5], last: 0, time: "07:05", plan: 1, endsIn: 27, skip: [19, 16], given: [4, 8], base: [47.5, 65, 82.5],
    contacts: [{ ago: 15, kind: "missed", channel: "message", reply: "coming" }],
  },
  {
    name: "Harini S", trainer: 1, weeks: 7, ago: [0, 3, 5], last: 0, time: "07:31", endsIn: 13, skip: [12, 14, 17], given: [4], base: [15, 27.5, 35],
    contacts: [{ ago: 11, kind: "week", channel: "message", reply: "coming" }],
  },
  {
    name: "Manoj P", trainer: 0, weeks: 8, ago: [1, 4], last: 1, endsIn: 11, skip: [22, 25], given: [4, 8], base: [40, 55, 70],
    contacts: [{ ago: 20, kind: "week", channel: "message", reply: "call-me" }],
  },
];

function build(recipe: Recipe, index: number, today: Day): Member {
  const startedOn = addDays(weekStart(today), -7 * recipe.weeks);
  const trainingDays = [...new Set(recipe.ago.map((n) => weekdayOf(addDays(today, -n))))];

  const visits: Day[] = [];
  for (let n = 7 * recipe.weeks + 6; n >= recipe.last; n--) {
    const day = addDays(today, -n);
    if (day < startedOn || recipe.skip?.includes(n)) continue;
    if (trainingDays.includes(weekdayOf(day))) visits.push(day);
  }

  const pauses: Pause[] = (recipe.pauses ?? []).map((p) => ({
    from: addDays(today, -p.from),
    until: addDays(today, -p.until),
  }));

  return {
    id: `m${index + 1}`,
    name: recipe.name,
    phone: `55500${String(101 + index).padStart(5, "0")}`,
    planId: gym.plans[Math.min(recipe.plan ?? 0, gym.plans.length - 1)].id,
    trainerId: gym.trainers[recipe.trainer % gym.trainers.length].id,
    startedOn,
    expiresOn: addDays(today, recipe.endsIn),
    trainingDays,
    under18: recipe.under18 ?? false,
    messagesOk: true,
    dueAmount: recipe.due ?? 0,
    visits,
    pauses,
    contacts: (recipe.contacts ?? []).map(({ ago, ...c }) => ({ ...c, day: addDays(today, -ago) })),
    rewardsGiven: recipe.given ?? [],
    heightCm: recipe.body?.height,
    lifts: recipe.base
      ? {
          bench: progress(visits, 0, recipe.base[0], 2.5),
          squat: progress(visits, 1, recipe.base[1], 2.5),
          deadlift: progress(visits, 2, recipe.base[2], 5),
        }
      : {},
    measurements: recipe.body ? measure(recipe.body, startedOn, today) : [],
  };
}

/** Each lift comes round every third visit and goes up most times, not every time. */
function progress(visits: Day[], offset: number, base: number, step: number): LiftEntry[] {
  return visits
    .filter((_, i) => i % 3 === offset)
    .map((day, k) => ({ day, kg: base + step * (k - Math.floor(k / 3)) }));
}

function measure(body: NonNullable<Recipe["body"]>, startedOn: Day, today: Day): Measurement[] {
  const [w0, c0] = body.from;
  const [w1, c1] = body.to;
  return [
    { day: startedOn, weightKg: w0, waistCm: c0 },
    { day: addDays(startedOn, 28), weightKg: round1(w0 + (w1 - w0) * 0.55), waistCm: Math.round(c0 + (c1 - c0) * 0.6) },
    { day: addDays(today, -2), weightKg: w1, waistCm: c1 },
  ];
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function seedState(today: Day): GymState {
  const members = RECIPES.map((recipe, i) => build(recipe, i, today));
  const enquiries: Enquiry[] = [
    {
      id: "e4", name: "Tanvi M", phone: "5550000204", goal: "Lose weight", source: "Website",
      createdOn: today, followUpOn: today, status: "open",
    },
    {
      id: "e3", name: "Gokul R", phone: "5550000203", goal: "Get stronger", source: "Walk-in",
      createdOn: addDays(today, -3), followUpOn: addDays(today, -1), status: "open",
    },
    {
      id: "e2", name: "Asha K", phone: "5550000202", goal: "General fitness", source: "Instagram",
      createdOn: addDays(today, -2), followUpOn: addDays(today, 1), trialOn: addDays(today, 1), status: "open",
    },
    {
      id: "e1", name: "Anjali C", phone: "5550000114", goal: "Lose weight", source: "Walk-in",
      createdOn: addDays(today, -16), followUpOn: addDays(today, -15), status: "joined", memberId: "m14",
    },
  ];
  const checkins = RECIPES.flatMap((r, i) =>
    r.time ? [{ memberId: `m${i + 1}`, day: today, time: r.time }] : [],
  ).sort((a, b) => b.time.localeCompare(a.time));

  return { today, members, enquiries, tasks: [], checkins };
}
