import type { Contact, Day, Weekday } from "../lib/types.ts";

// The history in memory, before it is written to the database. Staff and plans are
// named by key ("desk", "vikram", "month") and get their real ids when it is written.

/** An instant written as India time, "2027-01-01T06:40:12+05:30". Sorts correctly as plain text. */
export type Moment = string;

export type StaffKey = string;
export type Method = "cash" | "upi" | "card" | "bank";
export type Source = "walk-in" | "website" | "phone" | "instagram" | "referral" | "google";
export type Stage = "new" | "contacted" | "trial" | "joined" | "lost";
export type LostReason = "price" | "location" | "timing" | "elsewhere" | "no-reply" | "other";

export interface Plan {
  key: string;
  name: string;
  months: number;
  price: number;
}

interface Stamps {
  createdAt: Moment;
  updatedAt: Moment;
}

export interface TermRecord extends Stamps {
  id: string;
  plan: Plan;
  kind: "new" | "renewal";
  discount: number;
  soldOn: Day;
  soldBy: StaffKey;
  startsOn: Day;
  endsOn: Day;
  cancelledOn: Day | null;
}

export interface PaymentRecord {
  id: string;
  /** Null for a sale that is not a plan. */
  term: TermRecord | null;
  kind: "new" | "renewal" | "other";
  method: Method;
  amount: number;
  paidAt: Moment;
  receivedBy: StaffKey;
  refundOf: PaymentRecord | null;
  note: string | null;
}

export interface VisitRecord {
  id: string;
  day: Day;
  at: Moment;
  by: StaffKey;
}

export interface ContactRecord extends Stamps {
  id: string;
  day: Day;
  kind: Contact["kind"] | "enquiry";
  channel: Contact["channel"];
  step: string | null;
  reply: Contact["reply"] | null;
  by: StaffKey;
}

export interface PauseRecord extends Stamps {
  id: string;
  from: Day;
  until: Day;
}

export interface TaskRecord extends Stamps {
  id: string;
  text: string;
  assignee: StaffKey;
  createdOn: Day;
  done: boolean;
}

export interface MeasurementRecord {
  id: string;
  day: Day;
  weightKg: number;
  waistCm: number;
  at: Moment;
}

export interface MemberRecord extends Stamps {
  id: string;
  name: string;
  phone: string;
  trainer: StaffKey;
  trainingDays: Weekday[];
  under18: boolean;
  messagesOk: boolean;
  joinedOn: Day;
  snoozedUntil: Day | null;
  terms: TermRecord[];
  payments: PaymentRecord[];
  visits: VisitRecord[];
  contacts: ContactRecord[];
  pauses: PauseRecord[];
  tasks: TaskRecord[];
  measurements: MeasurementRecord[];
}

export interface LeadRecord extends Stamps {
  id: string;
  name: string;
  phone: string;
  source: Source;
  stage: Stage;
  goal: string | null;
  enquiredOn: Day;
  followUpOn: Day;
  trialOn: Day | null;
  owner: StaffKey | null;
  lostReason: LostReason | null;
  note: string | null;
  contactedOn: Day | null;
  closedOn: Day | null;
  /** The member this lead became. */
  member: MemberRecord | null;
  contacts: ContactRecord[];
}

export interface GymHistory {
  members: MemberRecord[];
  leads: LeadRecord[];
}
