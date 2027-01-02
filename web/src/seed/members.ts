import { absenceOf, buildAttention, isPaused, type AttentionItem } from "../lib/attention.ts";
import { addDays, diffDays, weekdayOf } from "../lib/dates.ts";
import type { Day, Reply } from "../lib/types.ts";
import { arrival, atDesk, dayOf, deskMinute, followUpMinute, later, minuteOf, moment, usualHour } from "./clock.ts";
import {
  checkIn, join, latestTerm, logContact, memberOf, owed, pauseFor, pay, refund, renew, replyAfter, type Life, type Person,
} from "./desk.ts";
import { routine } from "./people.ts";
import type { Random } from "./random.ts";
import type { Method, Moment, Plan, StaffKey, TermRecord } from "./records.ts";
import { festivalShare, offerSeason, renewalMood, turnout } from "./season.ts";
import { NAMES } from "./usual.ts";

// Ordinary members. Each one is lived through a day at a time, from joining until
// yesterday: they train or miss, renew or drift away, and staff work through the same
// follow-up list the app shows. Today's list is then whatever is honestly left over.

export interface PlanChoice {
  month: Plan;
  quarter: Plan;
  year: Plan;
}

/** How often staff get to a row of the follow-up list on any one day. */
const DILIGENCE: Record<string, number> = {
  week: 0.75, call: 0.7, manager: 0.65, task: 0.65, expiry: 0.92, dues: 0.6,
};

/** The same for people who missed one planned day, and two or more. Most come back by themselves after one, and trainers know it. */
const DILIGENCE_MISSED = { one: 0.07, more: 0.55 };

/** Trainers differ: how many members each has, and how well those members stay. */
const TRAINERS: Record<StaffKey, { share: number; renewals: number }> = {
  vikram: { share: 32, renewals: 0 },
  meera: { share: 30, renewals: 0.07 },
  arun: { share: 22, renewals: -0.08 },
  nisha: { share: 16, renewals: 0.02 },
};

export function ordinaryPerson(name: string, phone: string, rng: Random): Person {
  return {
    name,
    phone,
    trainer: rng.weighted(Object.fromEntries(Object.entries(TRAINERS).map(([key, t]) => [key, t.share]))),
    trainingDays: routine(rng),
    under18: rng.chance(0.05),
    messagesOk: !rng.chance(0.06),
  };
}

export function payMethod(amount: number, rng: Random): Method {
  return amount >= 8000
    ? rng.weighted({ upi: 38, bank: 32, card: 22, cash: 8 })
    : rng.weighted({ upi: 58, cash: 26, card: 13, bank: 3 });
}

const OTHER_SALES: { note: string; price: number }[] = [
  { note: "Shaker bottle", price: 350 },
  { note: "Personal training session", price: 800 },
  { note: "Locker for a month", price: 300 },
  { note: "Lifting gloves", price: 450 },
  { note: "Gym towel", price: 250 },
  { note: "Resistance band", price: 400 },
  { note: "Personal training, 8 sessions", price: 5000 },
];

/** What somebody plans to do when a term runs out: never renew (null), or renew this many days from its end. */
interface Intention {
  term: TermRecord;
  renewsAfter: number | null;
}

/**
 * One member from joining until the day before `today`. What they buy and pay comes from a stream
 * of its own, `money`, so a change to how people train leaves the takings nearly as they were.
 */
export function liveThrough(
  person: Person, joinedAt: Moment, plans: PlanChoice, offer: number, today: Day, rng: Random, money: Random,
): Life {
  const firstPlan = plans[money.weighted({ month: 54, quarter: 32, year: 14 })];
  const joinedOn = dayOf(joinedAt);
  const life = join(person, firstPlan, discountFor(firstPlan, joinedOn, offer, money), joinedAt, atDesk(joinedOn, rng), rng);

  const keen = 0.62 + rng.next() * 0.35;
  const usual = usualHour(rng);
  const yesterday = addDays(today, -1);
  const lastPlanned = lastPlannedDay(person, yesterday);
  let instalment = sell(life, latestTerm(life), joinedAt, money);
  let intention: Intention | null = null;
  // Travel, exams, a wedding, or simply losing the habit: no visits until this day.
  let awayUntil: Day | null = null;
  let stopsOn = givesUpOn(firstPlan, keen, joinedOn, money);

  /** Money matters, seen to at this moment: an instalment that is due, then a renewal. */
  const settle = (at: Moment) => {
    const day = dayOf(at);
    const renews = renewsOn(day);
    if (instalment && (renews || (instalment.on <= day && !(instalment.slides && goneQuiet(day))))) {
      pay(life, instalment.term, owed(life, instalment.term), payMethod(instalment.amount, money), at, atDesk(day, rng));
      instalment = null;
    }
    if (!renews) return;
    const plan = nextPlan(latestTerm(life).plan, plans, money);
    const soldAt = later(at, 2);
    instalment = sell(life, renew(life, plan, renewalDiscount(plan, day, money), soldAt, atDesk(day, rng)), soldAt, money);
    intention = null;
    awayUntil = null;
    stopsOn = givesUpOn(plan, keen, latestTerm(life).startsOn, money);
  };

  const renewsOn = (day: Day) =>
    intention !== null &&
    intention.renewsAfter !== null &&
    day >= addDays(latestTerm(life).endsOn, intention.renewsAfter) &&
    !isPaused(memberOf(life), day);

  /** Not seen for two weeks. */
  const goneQuiet = (day: Day) => diffDays(day, memberOf(life).visits.at(-1) ?? joinedOn) > 14;

  for (let day = joinedOn; day <= yesterday; day = addDays(day, 1)) {
    const member = memberOf(life);
    const left = diffDays(member.expiresOn, day);
    const current = left >= 0;
    const stopped = stopsOn !== null && day >= stopsOn;

    if (day === joinedOn) {
      // Half start on the day they join. The rest begin with their next training day.
      if (rng.chance(0.55)) checkIn(life, later(joinedAt, 9), atDoor(person, joinedAt, rng));
      continue;
    }
    if (left <= 6 && intention?.term !== latestTerm(life)) {
      intention = { term: latestTerm(life), renewsAfter: decideRenewal(person, latestTerm(life), keen, stopped, money) };
    }
    if (current && canPause(life, day) && rng.chance(0.0013)) {
      pauseFor(life, rng.pick([7, 10, 14, 15, 21, 30]), moment(day, deskMinute(day, rng)));
      continue;
    }
    if (current && !awayUntil && rng.chance(0.01 * (1.75 - keen))) {
      awayUntil = addDays(day, rng.weighted({ short: 30, long: 70 }) === "short" ? rng.whole(5, 10) : rng.whole(11, 30));
    }
    if (awayUntil && awayUntil <= day) awayUntil = null;

    const comes = comesOn(day);
    const arrives = comes ? arrival(day, usual, rng) : null;
    const listAt = followUpMinute(day, rng);
    const early = arrives !== null && arrives <= listAt;
    const visit = () => {
      if (arrives === null || pausedToday(life, day)) return;
      const at = moment(day, arrives, rng.whole(0, 59));
      checkIn(life, at, atDoor(person, at, rng));
      if (rng.chance(0.007)) sellExtra(life, later(at, 3), rng);
    };
    const business = () => settle(moment(day, arrives === null ? deskMinute(day, rng) : arrives + 4, rng.whole(0, 59)));

    if (early) {
      visit();
      business();
    }
    const reply = followUp(life, moment(day, listAt, rng.whole(0, 59)), rng);
    // Most of those who say they are coming still take their time.
    if (reply === "coming" && awayUntil && rng.chance(0.2)) awayUntil = addDays(day, rng.whole(1, 4));
    if (!early) {
      if (reply !== "pause") visit();
      business();
    }
  }
  return life;

  /** True when they would be on today's list for a missed day, and for nothing else, if they did not come any more. */
  function wouldBeListed(): boolean {
    const [row] = buildAttention({ ...life.state, today }, NAMES);
    return row !== undefined && row.kind === "missed" && row.also.length === 0;
  }

  function comesOn(day: Day): boolean {
    const member = memberOf(life);
    const left = diffDays(member.expiresOn, day);
    const planned = person.trainingDays.includes(weekdayOf(day));
    if (left < 0) {
      // Somebody renewing late trains that day. Very few try their luck on an ended plan.
      return renewsOn(day) || (left >= -2 && planned && rng.chance(0.05));
    }
    // A few come back before their pause is over, which ends it.
    if (isPaused(member, day)) return planned && diffDays(day, member.pauses[member.pauses.length - 1].from) > 3 && rng.chance(0.04);
    if (awayUntil || (stopsOn !== null && day >= stopsOn)) return false;
    // The routine holds on the last training day for nearly everyone, so today's list stays workable.
    // On a festival that goes only for those whom the app would list today for skipping it. The others stay home as usual.
    if (day === lastPlanned && (festivalShare(day) === 1 || wouldBeListed())) return rng.chance(festivalShare(day) <= 0.6 ? 0.93 : 0.98);
    const fading = intention !== null && intention.renewsAfter === null ? 0.75 : 1;
    if (planned) return rng.chance(Math.min(0.98, (keen + 0.12) * turnout(day) * fading));
    // Making up for a missed day, or an extra session.
    const missedYesterday = person.trainingDays.includes(weekdayOf(addDays(day, -1))) && !member.visits.includes(addDays(day, -1));
    return rng.chance((missedYesterday ? 0.3 : 0.02) * festivalShare(day));
  }
}

function lastPlannedDay(person: Person, yesterday: Day): Day {
  let day = yesterday;
  while (!person.trainingDays.includes(weekdayOf(day))) day = addDays(day, -1);
  return day;
}

/** A visit would end a pause, so nobody trains on the day they asked for one. */
function pausedToday(life: Life, day: Day): boolean {
  return memberOf(life).pauses.some((p) => p.from === day);
}

/** Trainers check in the early members themselves. */
function atDoor(person: Person, at: Moment, rng: Random): StaffKey {
  return minuteOf(at) < 480 && rng.chance(0.55) ? person.trainer : atDesk(dayOf(at), rng);
}

/** A pause starts the same day, so not for somebody who has already trained. */
function canPause(life: Life, day: Day): boolean {
  const term = latestTerm(life);
  const member = memberOf(life);
  return term.startsOn <= day && diffDays(term.endsOn, day) >= 5 && !isPaused(member, day) && !member.visits.includes(day);
}

/** Some people with a long plan stop coming altogether. The day it happens, or null. */
function givesUpOn(plan: Plan, keen: number, startsOn: Day, rng: Random): Day | null {
  const chance = { 1: 0, 3: 0.14, 12: 0.35 }[plan.months] ?? 0;
  return keen < 0.78 && rng.chance(chance) ? addDays(startsOn, rng.whole(25, 30 * plan.months)) : null;
}

function discountFor(plan: Plan, day: Day, offer: number, rng: Random): number {
  if (!rng.chance(offerSeason(day) ? 0.5 + offer : 0.08 + offer)) return 0;
  return rng.pick(plan.months === 12 ? [1000, 1500, 2000] : plan.months === 3 ? [300, 400, 500] : [100, 200]);
}

function renewalDiscount(plan: Plan, day: Day, rng: Random): number {
  if (!rng.chance(offerSeason(day) ? 0.25 : 0.1)) return 0;
  return rng.pick(plan.months === 12 ? [500, 1000] : plan.months === 3 ? [200, 300] : [100]);
}

function nextPlan(plan: Plan, plans: PlanChoice, rng: Random): Plan {
  const weights = {
    1: { month: 84, quarter: 14, year: 2 },
    3: { month: 16, quarter: 76, year: 8 },
    12: { month: 12, quarter: 23, year: 65 },
  }[plan.months] ?? { month: 1, quarter: 1, year: 1 };
  return plans[rng.weighted(weights)];
}

/** Keen members stay, and so do members of trainers who look after them. Nobody's rate is perfect. */
function decideRenewal(person: Person, term: TermRecord, keen: number, stopped: boolean, rng: Random): number | null {
  const base = { 1: 0.84, 3: 0.75, 12: 0.64 }[term.plan.months] ?? 0.7;
  const chance = base + (keen - 0.8) * 0.7 + TRAINERS[person.trainer].renewals + renewalMood(term.endsOn) - (stopped ? 0.45 : 0);
  if (!rng.chance(Math.min(0.96, chance))) return null;
  const when = rng.weighted({ early: 52, soon: 30, late: 12, returns: 6 });
  if (when === "early") return rng.whole(-6, 0);
  if (when === "soon") return rng.whole(1, 4);
  if (when === "late") return rng.whole(5, 13);
  return rng.whole(15, 50);
}

interface Instalment {
  term: TermRecord;
  amount: number;
  on: Day;
  /** They let it slide if they have stopped coming by then, until they are back or renew. */
  slides: boolean;
}

/** Takes the money for a new term. Most pay in full. Some pay part now, or renew on trust, and bring the rest within eight weeks. */
function sell(life: Life, term: TermRecord, at: Moment, rng: Random): Instalment | null {
  const price = term.plan.price - term.discount;
  const splits = { 1: 0.1, 3: 0.23, 12: 0.45 }[term.plan.months] ?? 0;
  const onTrust = term.kind === "renewal" && term.plan.months < 12 && rng.chance(0.12);
  const now = onTrust ? 0 : rng.chance(splits) ? Math.round((price * rng.pick([0.4, 0.5, 0.6])) / 500) * 500 : price;
  if (now > 0) pay(life, term, now, payMethod(now, rng), later(at, 1), term.soldBy);
  if (now === price) return null;
  const days = rng.weighted({ soon: 52, late: 48 }) === "soon" ? rng.whole(7, 28) : rng.whole(29, 56);
  return { term, amount: price - now, on: addDays(dayOf(at), days), slides: rng.chance(0.35) };
}

function sellExtra(life: Life, at: Moment, rng: Random): void {
  const item = rng.pick(OTHER_SALES);
  const sale = pay(life, null, item.price, payMethod(item.price, rng), at, atDesk(dayOf(at), rng), item.note);
  // Now and then something goes back.
  if (rng.chance(0.015)) refund(life, sale, false, later(at, 12), "manager");
}

/** Staff open the follow-up list and may get to this member. Returns what the member said, if anything. */
function followUp(life: Life, at: Moment, rng: Random): Reply | null {
  const day = dayOf(at);
  const [item] = buildAttention({ ...life.state, today: day }, NAMES);
  if (!item || !rng.chance(item.kind === "missed" ? diligenceMissed(life, day) : DILIGENCE[item.kind])) return null;
  // After six reminders about the same money, the desk stops asking.
  const reminders = memberOf(life).contacts.filter((c) => c.kind === "dues" && c.day >= latestTerm(life).soldOn);
  if (item.kind === "dues" && reminders.length >= 6) return null;
  return answer(life, item, at, rng);
}

/** The app lists people who skipped a festival. Staff know better than to ask them where they were. */
function diligenceMissed(life: Life, day: Day): number {
  const days = absenceOf(memberOf(life), day).missed.filter((d) => festivalShare(d) === 1).length;
  return days === 0 ? 0 : days === 1 ? DILIGENCE_MISSED.one : DILIGENCE_MISSED.more;
}

function answer(life: Life, item: AttentionItem, at: Moment, rng: Random): Reply | null {
  const day = dayOf(at);
  const { messagesOk } = memberOf(life);
  // Without consent there are no messages, so the desk rings instead.
  const channel = messagesOk ? item.channel : "call";
  const by = item.who.id === "desk" ? atDesk(day, rng) : item.who.id;
  if (item.kind === "enquiry") return null;
  logContact(life, { kind: item.kind, channel, ...(item.step ? { step: item.step } : {}) }, at, by, item.taskId);
  if (item.kind === "expiry" || item.kind === "dues") return null;

  // "No answer" is for a call nobody picked up, and puts them back on the list tomorrow. A message
  // without a reply is only a message without a reply: the next one waits its week.
  const said = channel === "message"
    ? rng.weighted({ nothing: 58, coming: 33, pause: 3, "call-me": 6 })
    : rng.weighted({ nothing: 13, coming: 53, pause: 5, "call-me": 4, "no-answer": 25 });
  if (said === "nothing" || (said === "pause" && !canPause(life, day))) return null;
  replyAfter(life, said, at, said === "pause" ? rng.pick([7, 10, 14, 21]) : undefined);
  return said;
}
