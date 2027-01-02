import { addDays } from "../lib/dates.ts";
import { GOALS } from "../lib/goals.ts";
import type { Day } from "../lib/types.ts";
import { atDesk, dayOf, isSunday, later, minuteOf, moment } from "./clock.ts";
import type { Random } from "./random.ts";
import type { LeadRecord, LostReason, Moment, Source, StaffKey } from "./records.ts";

// Enquiries, from the first contact to joining or giving up. The same rules as
// src/collections/Leads.ts and logContact in src/server/actions.ts: a follow-up moves the
// next one two days on, the first contact day is kept, and closing a lead dates it.

/** How many enquiries come from each place, and how many of them join. Sources really do differ. */
const SOURCES: Record<Source, { leads: number; join: number; lost: Record<LostReason, number> }> = {
  "walk-in": { leads: 118, join: 56, lost: { price: 30, location: 5, timing: 20, elsewhere: 15, "no-reply": 20, other: 10 } },
  instagram: { leads: 104, join: 13, lost: { price: 20, location: 20, timing: 5, elsewhere: 5, "no-reply": 45, other: 5 } },
  website: { leads: 78, join: 18, lost: { price: 20, location: 15, timing: 15, elsewhere: 15, "no-reply": 30, other: 5 } },
  google: { leads: 62, join: 20, lost: { price: 20, location: 20, timing: 15, elsewhere: 20, "no-reply": 20, other: 5 } },
  referral: { leads: 56, join: 32, lost: { price: 20, location: 15, timing: 30, elsewhere: 10, "no-reply": 15, other: 10 } },
  phone: { leads: 42, join: 12, lost: { price: 35, location: 15, timing: 20, elsewhere: 10, "no-reply": 15, other: 5 } },
};

export const LEAD_COUNT = Object.values(SOURCES).reduce((sum, s) => sum + s.leads, 0);

const NOTES = [
  "Prefers the evening batch.",
  "Asked about timings for women.",
  "Comparing us with a gym near the office.",
  "Wants to start after exams.",
  "Coming with a friend.",
  "Had a knee injury last year, wants to go slowly.",
  "Asked about personal training.",
  "Works night shifts, free in the mornings.",
  "Getting married in a few months.",
  "Asked if the yearly plan can be paid in two parts.",
];

/** An enquiry, and how it will end: the day and whether they join. */
export interface Enquiry {
  name: string;
  phone: string;
  source: Source;
  enquiredOn: Day;
  closesOn: Day;
  joins: boolean;
}

/** How long it takes somebody to join after asking. Walk-ins often do it on the spot. */
export function daysToJoin(source: Source, rng: Random): number {
  return source === "walk-in" ? rng.pick([0, 0, 0, 1, 2, 4, 6]) : source === "referral" ? rng.whole(0, 8) : rng.whole(2, 15);
}

/** Gives each enquiry its source, and decides which ones join. Exactly the numbers above, whatever the day. */
export function planEnquiries(days: Day[], today: Day, person: () => { name: string; phone: string }, rng: Random): Enquiry[] {
  const sources = rng.shuffle(Object.entries(SOURCES).flatMap(([source, s]) => Array.from({ length: s.leads }, () => source as Source)));
  const left = Object.fromEntries(Object.entries(SOURCES).map(([source, s]) => [source, s.join]));
  const drafts = days.map((enquiredOn, i) => {
    const source = sources[i];
    const joinsIn = daysToJoin(source, rng);
    return { ...person(), source, enquiredOn, joinsOn: addDays(enquiredOn, joinsIn), givesUpOn: addDays(enquiredOn, rng.chance(0.12) ? rng.whole(25, 60) : rng.whole(5, 24)) };
  });
  const joining = new Set(
    rng.shuffle(drafts.map((_, i) => i)).filter((i) => drafts[i].joinsOn < today && left[drafts[i].source]-- > 0),
  );
  return drafts.map(({ joinsOn, givesUpOn, ...draft }, i) => ({
    ...draft,
    joins: joining.has(i),
    closesOn: joining.has(i) ? joinsOn : givesUpOn,
  }));
}

/** When the enquiry arrived. Forms and messages come at all hours, people only when the gym is open. */
function enquiryMinute(source: Source, day: Day, rng: Random): number {
  if (source === "walk-in" || source === "referral") return isSunday(day) ? rng.whole(420, 660) : rng.whole(600, 1210);
  if (source === "phone") return isSunday(day) ? rng.whole(560, 690) : rng.whole(560, 1200);
  return rng.whole(480, 1400);
}

/** A new enquiry, as the form or the desk saves it. */
export function openLead(enquiry: Omit<Enquiry, "closesOn" | "joins">, at: Moment, rng: Random): LeadRecord {
  const { name, phone, source, enquiredOn } = enquiry;
  return {
    id: rng.uuid(), name, phone, source, stage: "new", goal: rng.chance(0.9) ? rng.pick(GOALS) : null, enquiredOn,
    followUpOn: source === "website" ? enquiredOn : addDays(enquiredOn, 1),
    trialOn: null, owner: rng.chance(0.75) ? atDesk(enquiredOn, rng) : null, lostReason: null,
    note: rng.chance(0.22) ? rng.pick(NOTES) : null,
    contactedOn: null, closedOn: null, member: null, contacts: [], createdAt: at, updatedAt: at,
  };
}

/** Staff message or ring. The next follow-up moves two days on. */
export function contactLead(lead: LeadRecord, channel: "message" | "call", at: Moment, by: StaffKey, rng: Random): void {
  const day = dayOf(at);
  lead.contacts.push({
    id: rng.uuid(), day, kind: "enquiry", channel, step: null, reply: null, by, createdAt: at, updatedAt: at,
  });
  lead.followUpOn = addDays(day, 2);
  if (lead.stage === "new") lead.stage = "contacted";
  lead.contactedOn ??= day;
  lead.updatedAt = at;
}

/** A free first session. The next follow-up is set for the same day. */
export function bookTrial(lead: LeadRecord, trialOn: Day, at: Moment): void {
  lead.stage = "trial";
  lead.trialOn = trialOn;
  lead.followUpOn = trialOn;
  lead.contactedOn ??= dayOf(at);
  lead.updatedAt = at;
}

export function closeLead(lead: LeadRecord, end: { joined: true } | { lost: LostReason }, at: Moment): void {
  lead.stage = "lost" in end ? "lost" : "joined";
  lead.lostReason = "lost" in end ? end.lost : null;
  lead.contactedOn ??= dayOf(at);
  lead.closedOn = dayOf(at);
  lead.updatedAt = at;
}

/** What the desk needs about a walk-in before signing them up, in minutes. */
const SHOWING_AROUND = 25;

/**
 * One enquiry from the day it came in until it closed, or until yesterday if it is still open.
 * `joinedAt` is given for somebody whose membership is already known, and the lead closes at that moment.
 */
export function followLead(enquiry: Enquiry, today: Day, rng: Random, joinedAt?: Moment): LeadRecord {
  const { enquiredOn, closesOn, source, joins } = enquiry;
  const yesterday = addDays(today, -1);
  const cameAt = moment(enquiredOn, enquiryMinute(source, enquiredOn, rng), rng.whole(0, 59));
  const lead = openLead(enquiry, joinedAt && enquiredOn === closesOn ? later(joinedAt, -SHOWING_AROUND) : cameAt, rng);
  const wantsTrial = rng.chance(joins ? 0.68 : 0.27);

  for (let day = enquiredOn; day <= yesterday && day <= closesOn; day = addDays(day, 1)) {
    const first = day === enquiredOn;
    if (day === closesOn) {
      const minute = isSunday(day) ? rng.whole(600, 690) : rng.whole(1000, 1230);
      // A walk-in who joins on the spot has just been shown around.
      const at = joinedAt ?? (first ? later(lead.createdAt, SHOWING_AROUND) : moment(day, minute, rng.whole(0, 59)));
      closeLead(lead, joins ? { joined: true } : { lost: rng.weighted(SOURCES[source].lost) }, at);
      break;
    }
    const canReply = !first || minuteOf(lead.createdAt) < 1080;
    if (lead.followUpOn > day || !canReply || !rng.chance(0.86)) continue;

    const minute = isSunday(day) ? rng.whole(600, 700) : rng.whole(690, 980);
    const at = first ? later(lead.createdAt, rng.whole(8, 90)) : moment(day, minute, rng.whole(0, 59));
    contactLead(lead, source === "phone" || rng.chance(0.25) ? "call" : "message", at, atDesk(day, rng), rng);
    const trialOn = addDays(day, rng.whole(1, 3));
    if (wantsTrial && !lead.trialOn && trialOn <= closesOn) bookTrial(lead, trialOn, later(at, 6));
    else if (rng.chance(0.65)) {
      // The desk agrees a later day with them instead of the usual two days.
      lead.followUpOn = addDays(day, rng.whole(3, 8));
      lead.updatedAt = later(at, 4);
    }
  }
  return lead;
}
