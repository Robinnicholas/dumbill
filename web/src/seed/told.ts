import { addDays, addMonths, diffDays, weekdayOf } from "../lib/dates.ts";
import type { Day, Weekday } from "../lib/types.ts";
import { arrival, atDesk, deskMinute, followUpMinute, isSunday, later, moment, usualHour } from "./clock.ts";
import { checkIn, join, latestTerm, logContact, pauseFor, pay, refund, renew, replyAfter, type Life } from "./desk.ts";
import { bookTrial, closeLead, contactLead, openLead } from "./leads.ts";
import { measure } from "./measurements.ts";
import { payMethod, type PlanChoice } from "./members.ts";
import { random, type Random } from "./random.ts";
import type { LeadRecord, Moment } from "./records.ts";
import type { LeadStory, MemberStory } from "./storylines.ts";

// Turns the recipes in storylines.ts into full histories, through the same desk
// functions as everybody else.

/** Days of history that follow the recipe exactly. Before that, the odd planned day was missed. */
const EXACT_DAYS = 35;

interface PlannedTerm {
  plan: MemberStory["plans"][number];
  /** The day it is paid for. */
  soldOn: Day;
  /** Days of pause early in the term, so it ends on the right date. */
  pauseDays: number;
  pausedOn: Day;
}

/** Works back from the day the last term must end to the day the member joined. */
function planTerms(story: MemberStory, plans: PlanChoice, today: Day): PlannedTerm[] {
  const terms: PlannedTerm[] = [];
  let endsOn = addDays(today, story.endsIn - (story.pause?.days ?? 0));
  for (let i = story.plans.length - 1; i >= 0; i--) {
    const { months } = plans[story.plans[i]];
    const from = addMonths(endsOn, -months);
    // Three months from 28 February is 28 May. To end on the 31st, the plan was paused for three days.
    const pauseDays = diffDays(endsOn, addMonths(from, months));
    terms.unshift({ plan: story.plans[i], soldOn: i === 0 ? from : addDays(from, -(i % 4)), pauseDays, pausedOn: addDays(from, 2) });
    endsOn = from;
  }
  return terms;
}

export function tellMember(story: MemberStory, plans: PlanChoice, today: Day): { life: Life; lead: LeadRecord | null } {
  const rng = random(`story ${story.name}`);
  const usual = usualHour(rng);
  const [first, ...renewals] = planTerms(story, plans, today);
  const person = {
    name: story.name,
    phone: story.phone,
    trainer: story.trainer,
    trainingDays: story.trains.map((ago) => weekdayOf(addDays(today, -ago))).sort() as Weekday[],
    under18: story.under18 ?? false,
    messagesOk: !story.noMessages,
  };

  const askedAt = moment(first.soldOn, isSunday(first.soldOn) ? 430 : 1010, 20);
  const joinedAt = later(askedAt, 25);
  const life = join(person, plans[first.plan], 0, joinedAt, atDesk(first.soldOn, rng), rng);
  takeMoney(life, renewals.length === 0 ? story.due : undefined, later(joinedAt, 1));

  for (let day = first.soldOn; day < today; day = addDays(day, 1)) {
    const ago = diffDays(today, day);
    const visitAt = moment(day, arrival(day, usual, rng), rng.whole(0, 59));
    const deskAt = moment(day, deskMinute(day, rng), rng.whole(0, 59));

    for (const [i, term] of renewals.entries()) {
      if (term.soldOn !== day) continue;
      renew(life, plans[term.plan], 0, deskAt, atDesk(day, rng));
      takeMoney(life, i === renewals.length - 1 ? story.due : undefined, later(deskAt, 1));
    }
    for (const term of [first, ...renewals]) {
      if (term.pauseDays > 0 && term.pausedOn === day) pauseFor(life, term.pauseDays, deskAt);
    }
    if (story.pause?.ago === ago) pauseFor(life, story.pause.days, deskAt);

    if (trains(story, life, day, ago, rng)) {
      checkIn(life, day === first.soldOn ? later(joinedAt, 9) : visitAt, atDesk(day, rng));
    }
    for (const contact of story.contacts ?? []) {
      if (contact.ago !== ago) continue;
      const at = moment(day, followUpMinute(day, rng), rng.whole(0, 59));
      const { kind, channel, step, reply } = contact;
      const by = kind === "call" || kind === "expiry" ? atDesk(day, rng) : story.trainer;
      logContact(life, { kind, channel, ...(step ? { step } : {}) }, at, by);
      if (reply) replyAfter(life, reply, at);
    }
    if (story.refunded === ago) refund(life, life.record.payments[0], true, deskAt, "manager");
    if (story.bought?.ago === ago) pay(life, null, story.bought.amount, "upi", deskAt, atDesk(day, rng), story.bought.note);
    if (story.bought?.returned === ago) {
      const sale = life.record.payments.find((p) => p.kind === "other");
      if (sale) refund(life, sale, false, deskAt, "manager");
    }
  }
  if (story.body) life.record.measurements = measure(life.record, story.body.from, story.body.to, 5, rng);

  if (!story.lead) return { life, lead: null };
  const lead = openLead({ name: story.name, phone: story.phone, source: story.lead, enquiredOn: first.soldOn }, askedAt, rng);
  closeLead(lead, { joined: true }, joinedAt);
  lead.member = life.record;
  return { life, lead };
}

/** True when this person trained that day. */
function trains(story: MemberStory, life: Life, day: Day, ago: number, rng: Random): boolean {
  if (!story.trains.includes(ago % 7) || ago < story.last || story.missed?.includes(ago)) return false;
  if (day > latestTerm(life).endsOn || life.record.pauses.some((p) => p.from <= day && day <= p.until)) return false;
  return story.steady === true || ago <= EXACT_DAYS || rng.chance(0.88);
}

function takeMoney(life: Life, due: number | undefined, at: Moment): void {
  const term = latestTerm(life);
  const amount = term.plan.price - term.discount - (due ?? 0);
  pay(life, term, amount, payMethod(amount, life.rng), at, term.soldBy);
}

export function tellLead(story: LeadStory, today: Day): LeadRecord {
  const rng = random(`story ${story.name}`);
  const enquiredOn = addDays(today, -story.asked);
  const at = moment(enquiredOn, 645, 12);
  const lead = openLead({ name: story.name, phone: story.phone, source: story.source, enquiredOn }, at, rng);
  lead.goal = story.goal;
  lead.owner = "desk";
  lead.note = story.note ?? null;
  if (story.contacted !== undefined) {
    const day = addDays(today, -story.contacted);
    const contactedAt = day === enquiredOn ? later(at, 20) : moment(day, 690, 41);
    contactLead(lead, "message", contactedAt, "desk", rng);
    if (story.trialIn !== undefined) bookTrial(lead, addDays(today, story.trialIn), later(contactedAt, 15));
  }
  lead.followUpOn = addDays(today, story.followUpIn);
  return lead;
}
