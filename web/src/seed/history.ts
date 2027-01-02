import { gym as site } from "../config/gym.ts";
import { addDays } from "../lib/dates.ts";
import type { Day } from "../lib/types.ts";
import { isSunday, moment } from "./clock.ts";
import type { Life } from "./desk.ts";
import { followLead, LEAD_COUNT, planEnquiries } from "./leads.ts";
import { measureSome } from "./measurements.ts";
import { liveThrough, ordinaryPerson, type PlanChoice } from "./members.ts";
import { withOrigins } from "./origins.ts";
import { peopleFinder } from "./people.ts";
import { random } from "./random.ts";
import type { GymHistory, LeadRecord, MemberRecord, Moment, Plan } from "./records.ts";
import { newcomerDays } from "./season.ts";
import { LEAD_STORIES, MEMBER_STORIES } from "./storylines.ts";
import { tellLead, tellMember } from "./told.ts";
import { looksUsual } from "./usual.ts";

/** The gym opened a little over a year before today, so the last twelve months are all busy. */
export const OPEN_DAYS = 400;
/** People who joined in the opening weeks, and others who joined later. Most get the lead they came from in `origins.ts`. */
const FOUNDERS = 48;
const WITHOUT_ENQUIRY = 62;

const plan = (key: (typeof site.plans)[number]["id"]): Plan => {
  const found = site.plans.find((p) => p.id === key);
  if (!found) throw new Error(`The demo needs the plan "${key}" in src/config/gym.ts.`);
  return { key, name: found.name, months: found.months, price: found.price };
};

export const PLANS: PlanChoice = { month: plan("month"), quarter: plan("quarter"), year: plan("year") };

/** More than enough: the first or second year mostly does, and no day in 2027 or 2028 needs more than nine. */
const MOST_DRAWS = 40;

/**
 * A year at Northline Fitness, up to and including yesterday. The same every time for the same `today`:
 * the draws are tried in a fixed order, and the first year with believable totals is the one.
 * The people with a story and the enquiries in `leads.ts` are the same in every draw.
 */
export function northlineHistory(today: Day): GymHistory {
  for (let draw = 1; ; draw++) {
    const { lives, leads, person } = oneYear(today, draw);
    if (draw < MOST_DRAWS && !looksUsual(lives, leads, today)) continue;
    const members = byAge(lives.map((life) => life.record));
    return { members, leads: byAge(withOrigins(members, leads, addDays(today, -OPEN_DAYS), today, person)) };
  }
}

function oneYear(today: Day, draw: number): { lives: Life[]; leads: LeadRecord[]; person: () => { name: string; phone: string } } {
  const again = draw === 1 ? "" : ` ${draw}`;
  const rng = random("northline");
  const opened = addDays(today, -OPEN_DAYS);
  const yesterday = addDays(today, -1);
  const person = peopleFinder(rng, [...MEMBER_STORIES, ...LEAD_STORIES]);

  const told = MEMBER_STORIES.map((story) => tellMember(story, PLANS, today));
  const lives: Life[] = told.map((t) => t.life);
  const leads: LeadRecord[] = [
    ...told.flatMap((t) => t.lead ?? []),
    ...LEAD_STORIES.map((story) => tellLead(story, today)),
  ];

  const enquiryDays = newcomerDays(LEAD_COUNT, addDays(opened, 20), yesterday, rng);
  for (const enquiry of planEnquiries(enquiryDays, today, person, rng)) {
    const own = random(`lead ${enquiry.name}`);
    const lead = followLead(enquiry, today, own);
    // Joining and closing the lead are one step, so they share a moment.
    if (lead.stage === "joined") lead.member = newMember(enquiry, lead.updatedAt, 0);
    leads.push(lead);
  }
  for (const day of newcomerDays(FOUNDERS, opened, addDays(opened, 34), rng)) newMember(person(), joiningTime(day), 0.5);
  for (const day of newcomerDays(WITHOUT_ENQUIRY, addDays(opened, 35), yesterday, rng)) newMember(person(), joiningTime(day), 0);
  return { lives, leads, person };

  function joiningTime(day: Day): Moment {
    return moment(day, isSunday(day) ? rng.whole(420, 660) : rng.whole(960, 1230), rng.whole(0, 59));
  }

  function newMember({ name, phone }: { name: string; phone: string }, joinedAt: Moment, offer: number): MemberRecord {
    const own = random(`member ${name}${again}`);
    const life = liveThrough(ordinaryPerson(name, phone, own), joinedAt, PLANS, offer, today, own, random(`account ${name}${again}`));
    life.record.measurements = measureSome(life.record, own);
    lives.push(life);
    return life.record;
  }
}

function byAge<T extends { createdAt: string; id: string }>(list: T[]): T[] {
  return list.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}
