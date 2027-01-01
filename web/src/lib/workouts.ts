import type { LiftName, Weekday } from "./types.ts";

export interface Exercise {
  name: string;
  sets: number;
  reps: number;
  /** Set for the main lift, whose weight is tracked over time. */
  lift?: LiftName;
}

export interface Session {
  name: string;
  exercises: Exercise[];
}

export const LIFT_NAMES: Record<LiftName, string> = {
  bench: "Bench press",
  squat: "Squat",
  deadlift: "Deadlift",
};

/** One sample plan. In the real product the trainer assigns and edits this. */
export const SESSIONS: readonly Session[] = [
  {
    name: "Chest and shoulders",
    exercises: [
      { name: "Bench press", sets: 4, reps: 8, lift: "bench" },
      { name: "Shoulder press", sets: 3, reps: 10 },
      { name: "Triceps pushdown", sets: 3, reps: 12 },
    ],
  },
  {
    name: "Legs",
    exercises: [
      { name: "Squat", sets: 4, reps: 6, lift: "squat" },
      { name: "Leg press", sets: 3, reps: 10 },
      { name: "Calf raise", sets: 3, reps: 15 },
    ],
  },
  {
    name: "Back",
    exercises: [
      { name: "Deadlift", sets: 3, reps: 5, lift: "deadlift" },
      { name: "Lat pulldown", sets: 3, reps: 10 },
      { name: "Seated row", sets: 3, reps: 10 },
    ],
  },
];

export function sessionFor(trainingDays: readonly Weekday[], weekday: Weekday): Session | null {
  const order = [...trainingDays].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  const index = order.indexOf(weekday);
  return index < 0 ? null : SESSIONS[index % SESSIONS.length];
}
