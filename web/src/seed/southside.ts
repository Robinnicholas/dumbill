import { addDays, diffDays, weekdayOf } from "../lib/dates.ts";
import type { Day, Weekday } from "../lib/types.ts";
import { isSunday, later, moment } from "./clock.ts";
import { checkIn, join, latestTerm, pay, renew, type Life } from "./desk.ts";
import { bookTrial, closeLead, contactLead, openLead } from "./leads.ts";
import { random } from "./random.ts";
import type { GymHistory, LeadRecord, Method, Plan, Source } from "./records.ts";

// A second gym with a handful of records. It only proves that gyms are kept apart, so it
// deliberately shares three phone numbers with Northline (Divya Ramesh, Karthik Varma and
// Tanvi Mehta), and its receipts count from 1 as well.

export const SOUTHSIDE_PLAN: Plan = { key: "month", name: "1 month", months: 1, price: 1200 };

const MEMBERS: { name: string; phone: string; joined: number; terms: number; visits: number[]; method: Method; due?: number }[] = [
  { name: "Tejas Rane", phone: "5550000101", joined: 80, terms: 3, visits: [75, 61, 40, 12, 5, 2], method: "upi" },
  { name: "Mitali Roy", phone: "5550000104", joined: 52, terms: 2, visits: [50, 33, 18, 3], method: "cash" },
  { name: "Gautam Sen", phone: "5560000003", joined: 45, terms: 1, visits: [44, 40, 31], method: "cash" },
  { name: "Leena Dutta", phone: "5560000004", joined: 20, terms: 1, visits: [19, 15, 8, 1], method: "card" },
  { name: "Owais Mir", phone: "5560000005", joined: 12, terms: 1, visits: [11, 9, 4, 2], method: "upi", due: 400 },
  { name: "Pragya Jain", phone: "5560000006", joined: 6, terms: 1, visits: [5, 3, 1], method: "upi" },
];

const LEADS: { name: string; phone: string; source: Source; asked: number; end: "open" | "trial" | "lost" | "joined" }[] = [
  { name: "Pragya Jain", phone: "5560000006", source: "walk-in", asked: 6, end: "joined" },
  { name: "Sohail Mirza", phone: "5550000201", source: "instagram", asked: 1, end: "open" },
  { name: "Trisha Paul", phone: "5560000012", source: "website", asked: 3, end: "trial" },
  { name: "Bikram Basu", phone: "5560000013", source: "phone", asked: 9, end: "open" },
  { name: "Aparna Kar", phone: "5560000014", source: "google", asked: 24, end: "lost" },
  { name: "Ritesh Nag", phone: "5560000015", source: "referral", asked: 31, end: "lost" },
  { name: "Joyeeta Pal", phone: "5560000016", source: "walk-in", asked: 38, end: "lost" },
  { name: "Arnab Dey", phone: "5560000017", source: "instagram", asked: 47, end: "lost" },
];

/** When the desk sees to somebody. Before noon, so it also works on a Sunday. */
const DESK = 640;

export function southsideHistory(today: Day): GymHistory {
  const rng = random("southside");
  const members = MEMBERS.map((m) => {
    const joinedOn = addDays(today, -m.joined);
    const joinedAt = moment(joinedOn, DESK);
    const person = {
      name: m.name, phone: m.phone, trainer: "isha", under18: false, messagesOk: true,
      trainingDays: [1, 3, 5].map((n) => weekdayOf(addDays(today, -n))).sort() as Weekday[],
    };
    const life = join(person, SOUTHSIDE_PLAN, 0, joinedAt, "owner", rng);
    payFor(life, joinedAt, m.method, m.terms === 1 ? m.due : undefined);

    for (let day = addDays(joinedOn, 1); day < today; day = addDays(day, 1)) {
      const ago = diffDays(today, day);
      if (m.visits.includes(ago)) checkIn(life, moment(day, isSunday(day) ? 500 : 1090 + ago), "isha");
      if (day === latestTerm(life).endsOn && life.record.terms.length < m.terms) {
        renew(life, SOUTHSIDE_PLAN, 0, moment(day, DESK), "owner");
        payFor(life, moment(day, DESK), m.method, undefined);
      }
    }
    return life.record;
  });

  const leads = LEADS.map((l): LeadRecord => {
    const enquiredOn = addDays(today, -l.asked);
    const lead = openLead({ name: l.name, phone: l.phone, source: l.source, enquiredOn }, moment(enquiredOn, DESK - 25), rng);
    lead.owner = "owner";
    if (l.end === "joined") {
      closeLead(lead, { joined: true }, moment(enquiredOn, DESK));
      lead.member = members.find((m) => m.phone === l.phone) ?? null;
      return lead;
    }
    if (l.asked === 1) return lead;
    const at = moment(addDays(enquiredOn, 1), DESK);
    contactLead(lead, "message", at, "owner", rng);
    if (l.end === "trial") bookTrial(lead, addDays(today, 1), later(at, 5));
    if (l.end === "lost") closeLead(lead, { lost: "no-reply" }, moment(addDays(enquiredOn, 12), DESK));
    return lead;
  });
  return { members, leads };
}

function payFor(life: Life, at: string, method: Method, due: number | undefined): void {
  pay(life, latestTerm(life), SOUTHSIDE_PLAN.price - (due ?? 0), method, later(at, 1), "owner");
}
