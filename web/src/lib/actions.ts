import { gym, planOf } from "../config/gym.ts";
import { addDays, addMonths, diffDays } from "./dates.ts";
import type {
  Contact,
  Enquiry,
  EnquirySource,
  GymState,
  LiftName,
  Member,
  Reply,
  Weekday,
} from "./types.ts";

// Every change is a plain function from one state to the next, so the same rules
// can move behind Payload later without touching the screens.

/**
 * The 10 digits of an Indian mobile number, typed with or without 0, 91 or +91 in front and with any spaces or
 * dashes. Null for anything else: letters, or another country's code, mean it is not such a number.
 */
export function cleanPhone(input: string): string | null {
  const typed = input.replace(/[^\p{L}\p{N}+]/gu, "");
  return /^(?:\+?91|0)?(\d{10})$/.exec(typed)?.[1] ?? null;
}

export function formatPhone(phone: string): string {
  return phone.length === 10 ? `${phone.slice(0, 5)} ${phone.slice(5)}` : phone;
}

function editMember(
  state: GymState,
  id: string,
  edit: (member: Member) => Member,
): GymState {
  return { ...state, members: state.members.map((m) => (m.id === id ? edit(m) : m)) };
}

function editEnquiry(
  state: GymState,
  id: string,
  edit: (enquiry: Enquiry) => Enquiry,
): GymState {
  return { ...state, enquiries: state.enquiries.map((e) => (e.id === id ? edit(e) : e)) };
}

/** Who already uses this number. Pass the enquiry being converted so it doesn't match itself. */
export function whoHasPhone(state: GymState, phone: string, exceptEnquiry?: string): string | null {
  return (
    state.members.find((m) => m.phone === phone)?.name ??
    state.enquiries.find((e) => e.phone === phone && e.status === "open" && e.id !== exceptEnquiry)?.name ??
    null
  );
}

export function addEnquiry(
  state: GymState,
  input: { name: string; phone: string; goal: string; source: EnquirySource },
): GymState {
  const enquiry: Enquiry = {
    id: `e${state.enquiries.length + 1}`,
    ...input,
    createdOn: state.today,
    // A website visitor is waiting for a call. A walk-in has just been spoken to.
    followUpOn: input.source === "Website" ? state.today : addDays(state.today, 1),
    status: "open",
  };
  return { ...state, enquiries: [enquiry, ...state.enquiries] };
}

export function enquiryMessaged(state: GymState, id: string): GymState {
  return editEnquiry(state, id, (e) => ({ ...e, followUpOn: addDays(state.today, 2) }));
}

export function bookTrial(state: GymState, id: string, inDays: number): GymState {
  const trialOn = addDays(state.today, inDays);
  return editEnquiry(state, id, (e) => ({ ...e, trialOn, followUpOn: trialOn }));
}

export function closeEnquiry(state: GymState, id: string): GymState {
  return editEnquiry(state, id, (e) => ({ ...e, status: "closed" }));
}

export interface JoinInput {
  enquiryId?: string;
  name: string;
  phone: string;
  planId: string;
  trainerId: string;
  trainingDays: Weekday[];
  under18: boolean;
  messagesOk: boolean;
  paid: number;
}

export function joinMember(state: GymState, input: JoinInput): { state: GymState; id: string } {
  const plan = planOf(input.planId);
  const id = `m${state.members.length + 1}`;
  const member: Member = {
    id,
    name: input.name,
    phone: input.phone,
    planId: plan.id,
    trainerId: input.trainerId,
    startedOn: state.today,
    expiresOn: addMonths(state.today, plan.months),
    trainingDays: input.trainingDays,
    under18: input.under18,
    messagesOk: input.messagesOk,
    dueAmount: Math.max(0, plan.price - input.paid),
    visits: [],
    pauses: [],
    contacts: [],
    rewardsGiven: [],
    lifts: {},
    measurements: [],
  };
  let next: GymState = { ...state, members: [member, ...state.members] };
  if (input.enquiryId) {
    next = editEnquiry(next, input.enquiryId, (e) => ({ ...e, status: "joined", memberId: id }));
  }
  return { state: next, id };
}

export function pauseMember(state: GymState, id: string, days: number): GymState {
  return editMember(state, id, (m) => ({
    ...m,
    pauses: [...m.pauses, { from: state.today, until: addDays(state.today, days - 1) }],
    // Paused days are added back to the plan.
    expiresOn: addDays(m.expiresOn, days),
  }));
}

export function resumeMember(state: GymState, id: string): GymState {
  const yesterday = addDays(state.today, -1);
  return editMember(state, id, (m) => {
    let unused = 0;
    const pauses = m.pauses.flatMap((p) => {
      if (!(p.from <= state.today && state.today <= p.until)) return [p];
      unused += diffDays(p.until, yesterday);
      return p.from <= yesterday ? [{ ...p, until: yesterday }] : [];
    });
    return { ...m, pauses, expiresOn: addDays(m.expiresOn, -unused) };
  });
}

export function checkIn(state: GymState, id: string, time: string): GymState {
  const { today } = state;
  if (state.checkins.some((c) => c.memberId === id && c.day === today)) return state;
  const resumed = resumeMember(state, id);
  const next = editMember(resumed, id, (m) => ({
    ...m,
    snoozedUntil: undefined,
    visits: m.visits.includes(today) ? m.visits : [...m.visits, today],
  }));
  return { ...next, checkins: [{ memberId: id, day: today, time }, ...next.checkins] };
}

/** Records that staff sent the message or made the call. */
export function logContact(
  state: GymState,
  memberId: string,
  contact: Omit<Contact, "day">,
  taskId?: string,
): GymState {
  const next = editMember(state, memberId, (m) => ({
    ...m,
    contacts: [...m.contacts, { ...contact, day: state.today }],
  }));
  if (!taskId) return next;
  return { ...next, tasks: next.tasks.map((t) => (t.id === taskId ? { ...t, done: true } : t)) };
}

/** What the member said decides what happens next. */
export function recordReply(
  state: GymState,
  memberId: string,
  reply: Reply,
  pauseDays = 14,
): GymState {
  const member = state.members.find((m) => m.id === memberId);
  if (!member) return state;

  let next = editMember(state, memberId, (m) => ({
    ...m,
    contacts: m.contacts.map((c, i) => (i === m.contacts.length - 1 ? { ...c, reply } : c)),
  }));

  if (reply === "coming") {
    next = editMember(next, memberId, (m) => ({ ...m, snoozedUntil: addDays(state.today, 3) }));
  } else if (reply === "pause") {
    next = pauseMember(next, memberId, pauseDays);
  } else if (reply === "call-me") {
    next = {
      ...next,
      tasks: [
        ...next.tasks,
        {
          id: `t${next.tasks.length + 1}`,
          memberId,
          text: "Asked for a call back.",
          trainerId: member.trainerId,
          createdOn: state.today,
          done: false,
        },
      ],
    };
  }
  return next;
}

/** No answer: off today's list. Whether they are back tomorrow is up to the rules in attention.ts. */
export function tryAgainTomorrow(state: GymState, memberId: string): GymState {
  return editMember(state, memberId, (m) => ({ ...m, snoozedUntil: state.today }));
}

export function renewMember(state: GymState, id: string, planId: string): GymState {
  const plan = planOf(planId);
  return editMember(state, id, (m) => ({
    ...m,
    planId: plan.id,
    expiresOn: addMonths(m.expiresOn > state.today ? m.expiresOn : state.today, plan.months),
  }));
}

export function payDues(state: GymState, id: string): GymState {
  return editMember(state, id, (m) => ({ ...m, dueAmount: 0 }));
}

export function setTrainingDays(state: GymState, id: string, days: Weekday[]): GymState {
  if (days.length === 0) return state;
  return editMember(state, id, (m) => ({ ...m, trainingDays: days }));
}

export function setMessagesOk(state: GymState, id: string, messagesOk: boolean): GymState {
  return editMember(state, id, (m) => ({ ...m, messagesOk }));
}

export function giveReward(state: GymState, id: string, weeks: number): GymState {
  if (!gym.rewards.some((r) => r.weeks === weeks)) return state;
  return editMember(state, id, (m) =>
    m.rewardsGiven.includes(weeks) ? m : { ...m, rewardsGiven: [...m.rewardsGiven, weeks] },
  );
}

export function saveLift(state: GymState, id: string, lift: LiftName, kg: number): GymState {
  return editMember(state, id, (m) => {
    const earlier = (m.lifts[lift] ?? []).filter((entry) => entry.day !== state.today);
    return { ...m, lifts: { ...m.lifts, [lift]: [...earlier, { day: state.today, kg }] } };
  });
}
