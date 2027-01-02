/** Local calendar day as YYYY-MM-DD. Sorts correctly as plain text. */
export type Day = string;

/** 0 is Sunday, matching Date.getDay(). */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type AbsenceLevel = "missed" | "week" | "call" | "manager";
export type ContactKind = AbsenceLevel | "expiry" | "dues" | "task";
export type Reply = "coming" | "pause" | "call-me" | "no-answer";

export interface Contact {
  day: Day;
  kind: ContactKind;
  channel: "message" | "call";
  /** Which expiry notice this was, so each one goes out once. */
  step?: string;
  reply?: Reply;
}

export interface Pause {
  from: Day;
  until: Day;
}

export type LiftName = "bench" | "squat" | "deadlift";

export interface LiftEntry {
  day: Day;
  kg: number;
}

export interface Measurement {
  day: Day;
  weightKg: number;
  waistCm: number;
}

export interface Member {
  id: string;
  name: string;
  phone: string;
  planId: string;
  trainerId: string;
  startedOn: Day;
  /** First day of the unbroken run of plans the member is on now. Left out when they never had a gap. */
  coveredFrom?: Day;
  /** The day the oldest plan with money still due was sold. */
  dueSince?: Day;
  expiresOn: Day;
  trainingDays: Weekday[];
  /** Under 18: no absence follow-up, no streaks, no progress tracking. */
  under18: boolean;
  messagesOk: boolean;
  dueAmount: number;
  visits: Day[];
  pauses: Pause[];
  contacts: Contact[];
  snoozedUntil?: Day;
  rewardsGiven: number[];
  heightCm?: number;
  lifts: Partial<Record<LiftName, LiftEntry[]>>;
  measurements: Measurement[];
}

export type EnquirySource = "Walk-in" | "Website" | "Phone" | "Instagram" | "Referral" | "Google";

export interface Enquiry {
  id: string;
  name: string;
  phone: string;
  goal: string;
  source: EnquirySource;
  createdOn: Day;
  followUpOn: Day;
  trialOn?: Day;
  status: "open" | "joined" | "closed";
  memberId?: string;
}

export interface Task {
  id: string;
  memberId: string;
  text: string;
  trainerId: string;
  createdOn: Day;
  done: boolean;
}

export interface Checkin {
  memberId: string;
  day: Day;
  time: string;
}

export interface GymState {
  /** The demo's "today". Data is rebuilt around it each new day. */
  today: Day;
  members: Member[];
  enquiries: Enquiry[];
  tasks: Task[];
  checkins: Checkin[];
}
