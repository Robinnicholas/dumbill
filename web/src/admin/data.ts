import type { Payload } from "payload";
import { cache } from "react";
import { buildAttention, type AttentionItem, type Names } from "../lib/attention.ts";
import { indiaDay } from "../lib/india.ts";
import type { Day, GymState } from "../lib/types.ts";
import { dbOf } from "../server/db.ts";
import { loadGymState, loadNames } from "../server/state.ts";

// Data that several parts of one page need. Each loader runs once per request,
// however many components ask for it.

export interface GymToday {
  gymId: string;
  today: Day;
  state: GymState;
  names: Names;
  /** The follow-up list: one row per person, most urgent first. */
  items: AttentionItem[];
  /** The same rows, by member or lead id. */
  bySubject: Map<string, AttentionItem>;
}

const loadState = cache(async (payload: Payload, gymId: string) => {
  const db = await dbOf({ payload, transactionID: undefined });
  const today = indiaDay();
  const [state, names] = await Promise.all([loadGymState(db, gymId, today), loadNames(db, gymId)]);
  return { today, state, names };
});

/** Trainers never see money, so for them the follow-up rules look at members who owe nothing. */
export function withoutMoney(state: GymState): GymState {
  return { ...state, members: state.members.map((member) => ({ ...member, dueAmount: 0 })) };
}

/**
 * The follow-up rules applied to this gym as it stands today. Pass `dues: false` for
 * someone who may not see money (`hasRole(user, DESK_ROLES)` says who may).
 */
export const loadGymToday = cache(async (payload: Payload, gymId: string, dues: boolean): Promise<GymToday> => {
  const loaded = await loadState(payload, gymId);
  const state = dues ? loaded.state : withoutMoney(loaded.state);
  const items = buildAttention(state, loaded.names);
  return { gymId, today: loaded.today, state, names: loaded.names, items, bySubject: new Map(items.map((item) => [item.subject.id, item])) };
});

export interface GymSettings {
  id: string;
  name: string;
  demoWhatsappNumber: string | null;
}

/** A gym's name and its demo WhatsApp number, if one is set. */
export const loadGymSettings = cache(async (payload: Payload, gymId: string): Promise<GymSettings> => {
  const gym = await payload.findByID({ collection: "gyms", id: gymId, depth: 0, overrideAccess: true });
  return { id: gym.id, name: gym.name, demoWhatsappNumber: gym.demoWhatsappNumber ?? null };
});

/** Names of the gym's staff by id, for list cells. */
export const loadStaffNames = cache(async (payload: Payload, gymId: string): Promise<Map<string, string>> => {
  const staff = await payload.find({
    collection: "users",
    where: { gym: { equals: gymId } },
    select: { name: true },
    depth: 0,
    limit: 0,
    // Only names, and only of the gym the listed row belongs to, which the reader may already see.
    overrideAccess: true,
  });
  return new Map(staff.docs.map((person) => [person.id, person.name]));
});
