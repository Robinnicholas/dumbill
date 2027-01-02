import type { AttentionItem } from "../lib/attention.ts";
import type { ContactKind, Reply } from "../lib/types.ts";
import type { Source, StaffKey } from "./records.ts";

// The named people of the demo. Each one shows one thing on the screen, today, whatever
// day the seed is run: everything is written as "how many days ago". The self-check at the
// end of the seed fails if one of them is not where this file says.

/** Where this person stands on today's follow-up list, or null if they must not be on it. */
export type Expected = Pick<AttentionItem, "kind" | "step" | "weight"> | null;

export interface MemberStory {
  name: string;
  phone: string;
  /** What this person is in the demo to show. */
  shows: string;
  expect: Expected;
  trainer: StaffKey;
  /** Training days, as "how many days ago" (0 to 6), so the story holds on any weekday. */
  trains: number[];
  /** Days since the last visit. */
  last: number;
  /** Planned days missed in the last five weeks, as days ago. */
  missed?: number[];
  /** Never misses a planned day, all the way back to joining. */
  steady?: true;
  /** Plan terms one after another, each renewed before the last one ended. */
  plans: ("month" | "quarter" | "year")[];
  /** Days until the current plan ends. Negative when it has ended. */
  endsIn: number;
  /** Still to pay on the current plan. */
  due?: number;
  under18?: true;
  noMessages?: true;
  /** Came from an enquiry, on the day they joined. */
  lead?: Source;
  pause?: { ago: number; days: number };
  contacts?: { ago: number; kind: ContactKind; channel: "message" | "call"; step?: string; reply?: Reply }[];
  /** The first payment given back and the plan ended, this many days ago. */
  refunded?: number;
  /** Something else bought at the desk, and perhaps given back. */
  bought?: { ago: number; note: string; amount: number; returned?: number };
  /** Weight and waist when they joined, and now. */
  body?: { from: [kg: number, cm: number]; to: [kg: number, cm: number] };
}

/** The notices the desk has already given about a plan ending. */
const told = (...given: [step: string, ago: number][]) =>
  given.map(([step, ago]) => ({ ago, kind: "expiry" as const, channel: "message" as const, step }));

export const MEMBER_STORIES: MemberStory[] = [
  // The absence ladder, lightest plate first.
  {
    name: "Divya Ramesh", phone: "5550000101", shows: "Missed one planned session: a light message from the trainer.",
    expect: { kind: "missed", weight: 10 },
    trainer: "meera", trains: [0, 2, 4], last: 4, plans: ["month", "month", "month"], endsIn: 19,
  },
  {
    name: "Farhan Sheikh", phone: "5550000102", shows: "Away more than a week: the trainer writes again.",
    expect: { kind: "week", weight: 15 },
    trainer: "vikram", trains: [1, 3, 5], last: 8, plans: ["quarter", "quarter"], endsIn: 40,
  },
  {
    name: "Sneha Pillai", phone: "5550000103", shows: "Away 12 days after two messages: time for the front desk to ring.",
    expect: { kind: "call", weight: 20 },
    trainer: "meera", trains: [2, 5], last: 12, plans: ["quarter", "quarter"], endsIn: 23,
    contacts: [{ ago: 8, kind: "missed", channel: "message" }, { ago: 5, kind: "week", channel: "message" }],
  },
  {
    name: "Karthik Varma", phone: "5550000104", shows: "Away 24 days, messages and a call unanswered: goes to the owner.",
    expect: { kind: "manager", weight: 25 },
    trainer: "vikram", trains: [1, 3], last: 24, plans: ["year"], endsIn: 212,
    contacts: [
      { ago: 20, kind: "missed", channel: "message" },
      { ago: 16, kind: "week", channel: "message" },
      { ago: 13, kind: "call", channel: "call", reply: "no-answer" },
    ],
  },
  {
    name: "Manoj Patil", phone: "5550000105", shows: "Asked for a call back: an open task for the trainer.",
    expect: { kind: "task", weight: 20 },
    trainer: "vikram", trains: [1, 4], last: 8, plans: ["month", "month"], endsIn: 15,
    contacts: [{ ago: 1, kind: "week", channel: "message", reply: "call-me" }],
  },

  // Plans ending.
  {
    name: "Ritu Agarwal", phone: "5550000106", shows: "Plan ends in 7 days: the first notice is due.",
    expect: { kind: "expiry", step: "7", weight: 10 },
    trainer: "arun", trains: [0, 2, 5], last: 2, plans: ["month", "month", "month", "month"], endsIn: 7,
  },
  {
    name: "Priya Gupta", phone: "5550000107", shows: "Plan ends in 3 days: the second notice is due.",
    expect: { kind: "expiry", step: "3", weight: 10 },
    trainer: "meera", trains: [1, 3, 5], last: 1, plans: ["quarter"], endsIn: 3, contacts: told(["7", 3]),
  },
  {
    name: "Sameer Khanna", phone: "5550000108", shows: "Plan ends today.",
    expect: { kind: "expiry", step: "0", weight: 15 },
    trainer: "vikram", trains: [0, 1, 4], last: 1, plans: ["month", "month"], endsIn: 0, contacts: told(["7", 7], ["3", 3]),
  },
  {
    name: "Imran Hussain", phone: "5550000109", shows: "Plan ended 2 days ago and not renewed yet.",
    expect: { kind: "expiry", step: "after", weight: 15 },
    trainer: "arun", trains: [0, 3, 5], last: 3, plans: ["month", "month", "month"], endsIn: -2,
    contacts: told(["7", 9], ["3", 4], ["0", 2]),
  },
  {
    name: "Joseph Mathew", phone: "5550000110", shows: "Plan ends in 2 days, but has not agreed to messages: WhatsApp is off, so the desk rings.",
    expect: { kind: "expiry", step: "3", weight: 10 },
    trainer: "nisha", trains: [0, 2, 4], last: 2, plans: ["quarter", "quarter"], endsIn: 2, noMessages: true,
    contacts: [{ ago: 4, kind: "expiry", channel: "call", step: "7" }],
  },

  // Money.
  {
    name: "Anjali Chopra", phone: "5550000111", shows: "Walked in, joined the same day, and still owes ₹500 of the first month.",
    expect: { kind: "dues", weight: 10 },
    trainer: "meera", trains: [0, 2, 4], last: 2, plans: ["month"], endsIn: 14, due: 500, lead: "walk-in",
  },
  {
    name: "Rohit Bhatt", phone: "5550000112", shows: "Moved city: the payment was refunded and the plan ended early.",
    expect: null,
    trainer: "arun", trains: [1, 3, 5], last: 22, plans: ["quarter"], endsIn: 62, refunded: 20,
  },

  // Looked after, so not on today's list.
  {
    name: "Nandini Bose", phone: "5550000113", shows: "Messaged yesterday about a week away: waiting for a reply.",
    expect: null,
    trainer: "nisha", trains: [1, 3, 5], last: 8, plans: ["quarter"], endsIn: 30,
    contacts: [{ ago: 1, kind: "week", channel: "message" }],
  },
  {
    name: "Lakshmi Menon", phone: "5550000114", shows: "Plan paused for a trip: no follow-up, and the paused days are added to the end.",
    expect: null,
    trainer: "meera", trains: [1, 3, 5], last: 10, plans: ["quarter", "quarter"], endsIn: 48, pause: { ago: 9, days: 15 },
  },
  {
    name: "Vivek Joshi", phone: "5550000115", shows: "Missed a week, was messaged, agreed to come, and came back.",
    expect: null,
    trainer: "vikram", trains: [0, 2, 5], last: 2, missed: [21, 19, 16], plans: ["month", "month", "quarter"], endsIn: 27,
    contacts: [{ ago: 15, kind: "week", channel: "message", reply: "coming" }],
  },
  {
    name: "Nikhil Das", phone: "5550000116", shows: "Under 18 and away 10 days: no message about missed days is ever suggested.",
    expect: null,
    trainer: "arun", trains: [1, 3, 5], last: 10, plans: ["month", "month"], endsIn: 17, under18: true,
  },
  {
    name: "Deepa Lal", phone: "5550000117", shows: "On a long streak: every planned day since joining.",
    expect: null,
    trainer: "meera", trains: [0, 1, 3], last: 1, steady: true, plans: ["year"], endsIn: 128,
  },
  {
    name: "Arjun Nair", phone: "5550000118",
    shows: "On routine, with a rest day yesterday, so no nudge. Has measurements, and a training session that was refunded.",
    expect: null,
    trainer: "vikram", trains: [0, 2, 4], last: 2, plans: ["quarter", "quarter", "quarter"], endsIn: 41,
    bought: { ago: 16, note: "Personal training session", amount: 800, returned: 14 },
    body: { from: [88.6, 101], to: [80.1, 91] },
  },
];

export interface LeadStory {
  name: string;
  phone: string;
  shows: string;
  expect: Expected;
  source: Source;
  goal: "Lose weight" | "Get stronger" | "General fitness";
  /** Days since they asked. */
  asked: number;
  /** Days until the next follow-up. Negative when it is overdue. */
  followUpIn: number;
  /** Days ago staff first messaged or rang. */
  contacted?: number;
  /** Days until the free trial. Negative when it has passed. */
  trialIn?: number;
  note?: string;
}

export const LEAD_STORIES: LeadStory[] = [
  {
    name: "Tanvi Mehta", phone: "5550000201", shows: "New enquiry from Instagram: the first message is due today.",
    expect: { kind: "enquiry", weight: 10 },
    source: "instagram", goal: "Lose weight", asked: 1, followUpIn: 0,
  },
  {
    name: "Gokul Raj", phone: "5550000202", shows: "Walked in 4 days ago and nobody has followed up: overdue.",
    expect: { kind: "enquiry", weight: 15 },
    source: "walk-in", goal: "Get stronger", asked: 4, followUpIn: -3, note: "Wants to see the squat racks again with a friend.",
  },
  {
    name: "Asha Kulkarni", phone: "5550000203", shows: "Had a free trial booked for yesterday: ask how it went.",
    expect: { kind: "enquiry", weight: 10 },
    source: "referral", goal: "General fitness", asked: 5, contacted: 4, trialIn: -1, followUpIn: 0,
  },
  {
    name: "Kabir Anand", phone: "5550000204", shows: "Free trial booked for tomorrow: on the lead board, not on today's list.",
    expect: null,
    source: "website", goal: "Get stronger", asked: 2, contacted: 2, trialIn: 1, followUpIn: 1, note: "Free after 7 in the evening.",
  },
];
