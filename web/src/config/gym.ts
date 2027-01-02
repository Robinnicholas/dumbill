// Everything that is specific to one gym lives here.
// Placeholder values: replace them with the real gym's details before the pitch.
// You can rename, reprice, add or remove plans, trainers and rewards. Keep at least one of each.

export const gym = {
  name: "Northline Fitness",
  short: "Northline",
  address: "Street and area, your city",
  phone: "55500 01000",
  hours: [
    { days: "Monday to Saturday", time: "5:30 am to 10 pm" },
    { days: "Sunday", time: "6 am to 12 noon" },
  ],
  website: {
    headline: "The gym that notices when you don't show up",
    intro: "It's easy to stop going when nobody asks why. Here you get a trainer, a plan and someone who checks in.",
    // Promises to the public. Agree each one with the owner first.
    firstMonth: [
      { when: "Day 1", what: "You meet your trainer, get measured and choose the days you'll train." },
      { when: "Week 1", what: "Your trainer writes your workout plan and goes through every exercise with you." },
      { when: "Any missed day", what: "Your trainer checks in. Travelling or busy? Pause your plan and lose no days." },
      { when: "Day 30", what: "We measure again and change the plan to match your progress." },
    ],
    planNote: "Every plan includes a trainer, a workout plan and free pauses.",
  },
  plans: [
    { id: "month", name: "1 month", months: 1, price: 1500 },
    { id: "quarter", name: "3 months", months: 3, price: 4000 },
    { id: "year", name: "12 months", months: 12, price: 13000 },
  ],
  trainers: [
    { id: "vikram", name: "Vikram" },
    { id: "meera", name: "Meera" },
  ],
  // The owner picks and pays for these. A week counts when the member trains on as many days as planned.
  rewards: [
    { weeks: 4, name: "Name on the regulars board" },
    { weeks: 8, name: "Shaker bottle, or 10% off at the counter" },
    { weeks: 12, name: "Free one-to-one trainer session" },
  ],
} as const;

export type PlanId = (typeof gym.plans)[number]["id"];

export function planOf(id: string) {
  return gym.plans.find((p) => p.id === id) ?? gym.plans[0];
}

export function trainerOf(id: string) {
  return gym.trainers.find((t) => t.id === id) ?? gym.trainers[0];
}

export function rupees(amount: number) {
  return `₹${new Intl.NumberFormat("en-IN").format(amount)}`;
}
