import type { Field, NumberField, PayloadRequest, TextField } from "payload";
import { isDay } from "../lib/india.ts";
import { isUuid } from "../lib/uuid.ts";

type DayOptions = Partial<Omit<TextField, "name" | "type" | "hasMany">>;

/** Fills in the member when a new record is opened from their page: /create?member=<id>. */
export function memberAsked({ req }: { req: PayloadRequest }): string | undefined {
  const asked = req.query?.member;
  return typeof asked === "string" && isUuid(asked) ? asked : undefined;
}

/**
 * A calendar day stored as YYYY-MM-DD text. A timestamp would move to the day
 * before or after depending on the timezone it is read in; plain text cannot.
 */
export function dayField(name: string, options: DayOptions = {}): Field {
  return {
    name,
    type: "text",
    validate: (value: unknown, { required }: { required?: boolean }) => {
      if (value == null || value === "") return required ? "Pick a date." : true;
      return isDay(value) || "Use a date like 2027-01-31.";
    },
    ...options,
    admin: {
      ...options.admin,
      components: {
        Field: "/admin/fields/DayField#DayField",
        Cell: "/admin/fields/DayCell#DayCell",
        ...options.admin?.components,
      },
    },
  } as Field;
}

type RupeeOptions = Partial<Omit<NumberField, "name" | "type" | "hasMany">>;

/** Whole rupees, 0 or more. Payload ignores its own `min` once a field has a `validate`. */
export function rupeeField(name: string, options: RupeeOptions = {}): Field {
  return {
    name,
    type: "number",
    validate: (value: unknown, { required }: { required?: boolean }) => {
      if (value == null) return required ? "Enter an amount." : true;
      return (Number.isInteger(value) && (value as number) >= 0) || "Use whole rupees, 0 or more.";
    },
    ...options,
    admin: {
      ...options.admin,
      components: { Field: "/admin/fields/RupeeField#RupeeField", Cell: "/admin/fields/RupeeCell#RupeeCell", ...options.admin?.components },
    },
  } as Field;
}

/** Which press of a button saved this, so that a repeat is recognised. Only src/server/repeats.ts reads them. */
export const requestFields: Field[] = [
  { name: "requestId", type: "text", hidden: true },
  { name: "requestDetails", type: "text", hidden: true },
];

const REACHED = { plan: "plans", trainer: "users" } as const;

/**
 * The plan or trainer of the member or plan term a record points at, as a column that lists
 * can show and filter on. Nothing is stored: Payload reads it through the relationship.
 */
export function reachThrough(paths: Partial<Record<keyof typeof REACHED, string>>): Field[] {
  return Object.entries(paths).map(([name, path]) => ({
    name,
    type: "relationship",
    relationTo: REACHED[name as keyof typeof REACHED],
    virtual: path,
    admin: { readOnly: true, components: { Cell: name === "trainer" ? "/admin/fields/StaffCell#StaffCell" : "/admin/fields/NameCell#NameCell" } },
  }));
}

export const WEEKDAY_OPTIONS = [
  { label: "Monday", value: "1" },
  { label: "Tuesday", value: "2" },
  { label: "Wednesday", value: "3" },
  { label: "Thursday", value: "4" },
  { label: "Friday", value: "5" },
  { label: "Saturday", value: "6" },
  { label: "Sunday", value: "0" },
];

export const METHOD_OPTIONS = [
  { label: "Cash", value: "cash" },
  { label: "UPI", value: "upi" },
  { label: "Card", value: "card" },
  { label: "Bank transfer", value: "bank" },
];

export const SOURCE_OPTIONS = [
  { label: "Walk-in", value: "walk-in" },
  { label: "Website", value: "website" },
  { label: "Phone", value: "phone" },
  { label: "Instagram", value: "instagram" },
  { label: "Referral", value: "referral" },
  { label: "Google", value: "google" },
];

export const STAGE_OPTIONS = [
  { label: "New", value: "new" },
  { label: "Contacted", value: "contacted" },
  { label: "Trial booked", value: "trial" },
  { label: "Joined", value: "joined" },
  { label: "Lost", value: "lost" },
];

export const LOST_REASON_OPTIONS = [
  { label: "Price", value: "price" },
  { label: "Too far", value: "location" },
  { label: "Timings", value: "timing" },
  { label: "Joined another gym", value: "elsewhere" },
  { label: "Stopped replying", value: "no-reply" },
  { label: "Other", value: "other" },
];

export const CONTACT_KIND_OPTIONS = [
  { label: "Missed a planned day", value: "missed" },
  { label: "Away 7 days", value: "week" },
  { label: "Away 10 days", value: "call" },
  { label: "Away 21 days", value: "manager" },
  { label: "Plan ending", value: "expiry" },
  { label: "Money due", value: "dues" },
  { label: "Call back", value: "task" },
  { label: "Enquiry", value: "enquiry" },
  { label: "Other", value: "other" },
];

export const CHANNEL_OPTIONS = [
  { label: "Opened in WhatsApp", value: "message" },
  { label: "Phone call", value: "call" },
];

export const REPLY_OPTIONS = [
  { label: "Coming back", value: "coming" },
  { label: "Wants a pause", value: "pause" },
  { label: "Asked for a call", value: "call-me" },
  { label: "No answer", value: "no-answer" },
];
