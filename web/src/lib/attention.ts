import { gym, rupees, trainerOf } from "../config/gym.ts";
import {
  addDays,
  diffDays,
  listWeekdays,
  longDay,
  plural,
  shortDay,
  weekdayName,
  weekdayOf,
} from "./dates.ts";
import type { AbsenceLevel, ContactKind, Day, GymState, Member } from "./types.ts";

// The follow-up ladder. These numbers are a proposal to test in the trial, not a proven standard.
const WEEK_AWAY = 7;
const CALL_AWAY = 10;
const MANAGER_AWAY = 21;
const MESSAGES_PER_30_DAYS = 2;

const ABSENCE_KINDS: readonly ContactKind[] = ["missed", "week", "call", "manager"];

/** Heavier plate, more urgent. Same colours as competition plates. */
export type Weight = 10 | 15 | 20 | 25;

const LEVEL_WEIGHT: Record<AbsenceLevel, Weight> = {
  missed: 10,
  week: 15,
  call: 20,
  manager: 25,
};

export interface AttentionItem {
  key: string;
  subject: { type: "member" | "enquiry"; id: string };
  kind: ContactKind | "enquiry";
  step?: string;
  taskId?: string;
  weight: Weight;
  count: number;
  unit: string;
  name: string;
  phone: string;
  reason: string;
  also: string[];
  who: { id: string; name: string };
  channel: "message" | "call";
  message: string;
}

const DESK = { id: "desk", name: "Front desk" };
const OWNER = { id: "owner", name: "Owner" };

export function firstName(name: string): string {
  return name.split(" ")[0];
}

export function isPaused(member: Member, today: Day): boolean {
  return member.pauses.some((p) => p.from <= today && today <= p.until);
}

export interface Absence {
  daysAway: number;
  /** Planned training days missed since the last visit. Today never counts: it isn't over. */
  missed: Day[];
  level: AbsenceLevel | null;
}

export function absenceOf(member: Member, today: Day): Absence {
  let since = member.visits.at(-1) ?? addDays(member.startedOn, -1);
  for (const p of member.pauses) {
    if (p.until < today && p.until > since) since = p.until;
  }

  const daysAway = Math.max(0, diffDays(today, since));
  const missed: Day[] = [];
  for (let i = 1; i < daysAway; i++) {
    const day = addDays(since, i);
    const paused = member.pauses.some((p) => p.from <= day && day <= p.until);
    if (!paused && member.trainingDays.includes(weekdayOf(day))) missed.push(day);
  }

  let level: AbsenceLevel | null = null;
  if (missed.length > 0) {
    if (daysAway >= MANAGER_AWAY) level = "manager";
    else if (daysAway >= CALL_AWAY) level = "call";
    else if (daysAway >= WEEK_AWAY) level = "week";
    else level = "missed";
  }
  return { daysAway, missed, level };
}

/** Members we are allowed to follow up when they stop coming. */
export function canFollowUp(member: Member, today: Day): boolean {
  return (
    !member.under18 &&
    member.messagesOk &&
    !isPaused(member, today) &&
    member.expiresOn >= today
  );
}

function absenceItem(member: Member, today: Day): AttentionItem | null {
  if (!canFollowUp(member, today)) return null;
  if (member.snoozedUntil && member.snoozedUntil >= today) return null;

  const { daysAway, missed, level } = absenceOf(member, today);
  if (!level) return null;

  const contacts = member.contacts.filter((c) => ABSENCE_KINDS.includes(c.kind));
  const lastSeen = addDays(today, -daysAway);
  if (contacts.some((c) => c.kind === level && c.day >= lastSeen)) return null;
  // One light message a week at most.
  if (level === "missed" && contacts.some((c) => diffDays(today, c.day) < 7)) return null;

  const recentMessages = contacts.filter(
    (c) => c.channel === "message" && diffDays(today, c.day) < 30,
  ).length;
  const byPhone =
    level === "call" || level === "manager" || recentMessages >= MESSAGES_PER_30_DAYS;

  const trainer = trainerOf(member.trainerId);
  const usual = `Usually trains ${listWeekdays(member.trainingDays)}.`;
  const reason =
    level === "missed"
      ? `Missed ${missed.map((d) => weekdayName(weekdayOf(d))).join(" and ")}. ${usual}`
      : `Last came ${plural(daysAway, "day")} ago. ${usual}`;

  const first = firstName(member.name);
  const options = "Reply 1 if you're coming, 2 to pause your plan, 3 if you'd like a call.";
  const message =
    level === "missed"
      ? `Hi ${first}, your next training day is ${nextTrainingDay(member, today)}. Shall I keep your workout ready? ${options} ${trainer.name}, ${gym.name}`
      : `Hi ${first}, it's ${trainer.name} from ${gym.name}. We haven't trained together for a while and I'd like to help you get going again. ${options}`;

  return {
    key: `${member.id}:${level}`,
    subject: { type: "member", id: member.id },
    kind: level,
    weight: LEVEL_WEIGHT[level],
    count: daysAway,
    unit: daysAway === 1 ? "day" : "days",
    name: member.name,
    phone: member.phone,
    reason,
    also: [],
    who: level === "manager" ? OWNER : level === "call" ? DESK : trainer,
    channel: byPhone ? "call" : "message",
    message,
  };
}

export function nextTrainingDay(member: Member, today: Day): string {
  for (let i = 0; i < 7; i++) {
    const day = addDays(today, i);
    if (member.trainingDays.includes(weekdayOf(day))) {
      return i === 0 ? "today" : i === 1 ? "tomorrow" : shortDay(day);
    }
  }
  return "this week";
}

function expiryItem(member: Member, today: Day): AttentionItem | null {
  const left = diffDays(member.expiresOn, today);
  if (left > 7 || left < -14) return null;

  const step = left > 3 ? "7" : left > 0 ? "3" : left === 0 ? "0" : "after";
  const sent = member.contacts.some(
    (c) => c.kind === "expiry" && c.step === step && diffDays(today, c.day) <= 14,
  );
  if (sent) return null;

  const first = firstName(member.name);
  const date = longDay(member.expiresOn);
  return {
    key: `${member.id}:expiry-${step}`,
    subject: { type: "member", id: member.id },
    kind: "expiry",
    step,
    weight: left > 0 ? 10 : 15,
    count: Math.abs(left),
    unit: Math.abs(left) === 1 ? "day" : "days",
    name: member.name,
    phone: member.phone,
    reason:
      left > 0
        ? `Plan ends in ${plural(left, "day")}, on ${shortDay(member.expiresOn)}.`
        : left === 0
          ? "Plan ends today."
          : `Plan ended ${plural(-left, "day")} ago.`,
    also: [],
    who: DESK,
    channel: "message",
    // Kept neutral. "Renew now" wording is likely to be billed by WhatsApp as marketing.
    message: `Hi ${first}, your ${gym.name} membership ${left < 0 ? "ended" : "ends"} on ${date}.`,
  };
}

function duesItem(member: Member, today: Day): AttentionItem | null {
  if (member.dueAmount <= 0) return null;
  if (member.contacts.some((c) => c.kind === "dues" && diffDays(today, c.day) < 7)) return null;
  return {
    key: `${member.id}:dues`,
    subject: { type: "member", id: member.id },
    kind: "dues",
    weight: 10,
    count: diffDays(today, member.startedOn),
    unit: "days",
    name: member.name,
    phone: member.phone,
    reason: `${rupees(member.dueAmount)} still to pay.`,
    also: [],
    who: DESK,
    channel: "message",
    message: `Hi ${firstName(member.name)}, ${rupees(member.dueAmount)} is due on your ${gym.name} membership. You can pay at the front desk.`,
  };
}

// Within one plate colour: people slipping away, then plans ending, then enquiries, then money.
const ORDER: Record<AttentionItem["kind"], number> = {
  manager: 0, call: 0, week: 0, missed: 0, task: 0, expiry: 1, enquiry: 2, dues: 3,
};

/** A plan ending tomorrow comes before one ending next week. Everything else, longest wait first. */
function soonest(item: AttentionItem): number {
  return item.kind === "expiry" && item.step !== "after" ? item.count : -item.count;
}

/** One list, one row per person, heaviest first. */
export function buildAttention(state: GymState): AttentionItem[] {
  const { today } = state;
  const rows: AttentionItem[] = [];

  for (const member of state.members) {
    const items: AttentionItem[] = [];
    for (const task of state.tasks) {
      if (task.done || task.memberId !== member.id) continue;
      const waiting = diffDays(today, task.createdOn);
      items.push({
        key: `task:${task.id}`,
        subject: { type: "member", id: member.id },
        kind: "task",
        taskId: task.id,
        weight: 20,
        count: waiting,
        unit: waiting === 1 ? "day" : "days",
        name: member.name,
        phone: member.phone,
        reason: task.text,
        also: [],
        who: trainerOf(task.trainerId),
        channel: "call",
        message: "",
      });
    }
    const found = [absenceItem(member, today), expiryItem(member, today), duesItem(member, today)];
    for (const item of found) if (item) items.push(item);
    if (items.length === 0) continue;

    items.sort((a, b) => b.weight - a.weight);
    const [first, ...rest] = items;
    rows.push({ ...first, also: rest.map((r) => r.reason) });
  }

  for (const enquiry of state.enquiries) {
    if (enquiry.status !== "open" || enquiry.followUpOn > today) continue;
    const late = diffDays(today, enquiry.followUpOn);
    const waiting = diffDays(today, enquiry.createdOn);
    rows.push({
      key: `enquiry:${enquiry.id}`,
      subject: { type: "enquiry", id: enquiry.id },
      kind: "enquiry",
      weight: late > 0 ? 15 : 10,
      count: waiting,
      unit: waiting === 1 ? "day" : "days",
      name: enquiry.name,
      phone: enquiry.phone,
      reason: enquiry.trialOn
        ? `Free trial was set for ${shortDay(enquiry.trialOn)}. Did they come?`
        : `New enquiry, ${enquiry.source.toLowerCase()}. Goal: ${enquiry.goal.toLowerCase()}.`,
      also: [],
      who: DESK,
      channel: "message",
      message: `Hi ${firstName(enquiry.name)}, thanks for asking about ${gym.name}. Your first session is free. Which day suits you this week?`,
    });
  }

  return rows.sort(
    (a, b) => b.weight - a.weight || ORDER[a.kind] - ORDER[b.kind] || soonest(a) - soonest(b),
  );
}

/** People a flat "2 days absent" rule would message even though they're on routine. */
export function restingMembers(state: GymState): Member[] {
  return state.members.filter((m) => {
    if (!canFollowUp(m, state.today)) return false;
    const a = absenceOf(m, state.today);
    return a.daysAway >= 2 && a.level === null;
  });
}

/** How many followed-up members came in again within 7 days. A count, not proof of cause. */
export function cameBack(state: GymState): { contacted: number; returned: number } {
  let contacted = 0;
  let returned = 0;
  for (const m of state.members) {
    const recent = m.contacts.filter(
      (c) => ABSENCE_KINDS.includes(c.kind) && diffDays(state.today, c.day) <= 30,
    );
    if (recent.length === 0) continue;
    contacted++;
    const back = recent.some((c) =>
      m.visits.some((v) => v > c.day && diffDays(v, c.day) <= 7),
    );
    if (back) returned++;
  }
  return { contacted, returned };
}

/** Messaged in the last week, no answer noted, not seen since and no next step due yet. */
export function waitingForReply(state: GymState): Member[] {
  return state.members.filter((m) => {
    if (absenceItem(m, state.today)) return false;
    const last = m.contacts.at(-1);
    if (!last || last.channel !== "message" || last.reply) return false;
    if (!ABSENCE_KINDS.includes(last.kind) || !canFollowUp(m, state.today)) return false;
    const lastVisit = m.visits.at(-1);
    return diffDays(state.today, last.day) < 7 && (!lastVisit || lastVisit < last.day);
  });
}
