import type { PayloadRequest, Where } from "payload";
import { DESK_ROLES, gymIdOf, hasRole, HEALTH_ROLES, idOf } from "../../access/gym.ts";
import { buildAttention } from "../../lib/attention.ts";
import { indiaDay } from "../../lib/india.ts";
import type { Day } from "../../lib/types.ts";
import type { User } from "../../payload-types.ts";
import { dbOf } from "../../server/db.ts";
import { loadGymState, loadNames } from "../../server/state.ts";
import { loadGymSettings, withoutMoney, type GymToday } from "../data.ts";
import { neverRan } from "../ui/format.ts";

export interface Term {
  id: string;
  plan: string;
  startsOn: Day;
  endsOn: Day;
  /** Price less discount. */
  toPay: number;
  paid: number;
  due: number;
  cancelledOn: Day | null;
}

/** Everything the top of a member's page shows, or null when this gym has no such member. */
export async function loadMember(req: PayloadRequest, user: User, memberId: string) {
  const { payload } = req;
  const gymId = gymIdOf(user);
  const today = indiaDay();
  const desk = hasRole(user, DESK_ROLES);
  const db = await dbOf({ payload, transactionID: undefined });
  const [state, names, settings] = await Promise.all([
    loadGymState(db, gymId, today, memberId),
    loadNames(db, gymId),
    loadGymSettings(payload, gymId),
  ]);
  const seen = desk ? state : withoutMoney(state);
  const [member] = seen.members;
  if (!member) return null;
  const items = buildAttention(seen, names);
  const gym: GymToday = { gymId, today, state: seen, names, items, bySubject: new Map(items.map((item) => [item.subject.id, item])) };

  const ofMember: Where = { member: { equals: memberId } };
  // A follow-up about money due tells a trainer that this member owes something.
  const theirFollowUps: Where = desk ? ofMember : { and: [ofMember, { kind: { not_equals: "dues" } }] };
  const asUser = { depth: 0, pagination: false, overrideAccess: false, user } as const;
  const [plans, covers, followUps, money, measurements] = await Promise.all([
    payload.find({ collection: "plans", ...asUser }),
    // Trainers may not read memberships. Only the days a plan covered are used, to tell a missed day from one without a plan.
    payload.find({
      collection: "memberships",
      where: { and: [ofMember, { gym: { equals: gymId } }] },
      select: { startsOn: true, endsOn: true, cancelledOn: true },
      depth: 0,
      pagination: false,
      overrideAccess: true,
    }),
    payload.find({ ...asUser, collection: "contacts", where: theirFollowUps, sort: "-createdAt", limit: 6 }),
    desk
      ? Promise.all([
          payload.find({ ...asUser, collection: "memberships", where: ofMember, sort: "startsOn" }),
          payload.find({ ...asUser, collection: "payments", where: ofMember, sort: "-paidAt" }),
        ])
      : null,
    // Somebody marked as under 18 later on can have some from before. They are not shown either.
    hasRole(user, HEALTH_ROLES) && !member.under18
      ? payload.find({ ...asUser, collection: "measurements", where: ofMember, sort: ["day", "createdAt"] })
      : null,
  ]);
  const planNames = new Map(plans.docs.map((plan) => [plan.id, plan.name]));
  const payments = money?.[1].docs ?? [];
  const terms = (money?.[0].docs ?? []).map((term): Term => {
    const toPay = term.price - term.discount;
    const paid = payments
      .filter((payment) => payment.membership && idOf(payment.membership) === term.id)
      .reduce((sum, payment) => sum + payment.amount, 0);
    return {
      id: term.id,
      plan: planNames.get(idOf(term.plan)) ?? "Plan",
      startsOn: term.startsOn,
      endsOn: term.endsOn,
      toPay,
      paid,
      due: term.cancelledOn ? 0 : Math.max(0, toPay - paid),
      cancelledOn: term.cancelledOn ?? null,
    };
  });

  return {
    today,
    desk,
    gym,
    settings,
    member,
    /** Null for a member with no plan term at all. */
    planEndsOn: member.planId ? member.expiresOn : null,
    planName: planNames.get(member.planId) ?? null,
    item: gym.bySubject.get(memberId),
    covers: covers.docs.filter((term) => !neverRan(term)).map(({ id, startsOn, endsOn }) => ({ id, startsOn, endsOn })),
    checkedInAt: state.checkins[0]?.time ?? null,
    followUps: followUps.docs,
    terms,
    payments,
    /** Oldest first. Empty for the front desk and for a member under 18. */
    measurements: measurements?.docs ?? [],
    /** Whether this person may measure this member. */
    measures: measurements !== null,
  };
}

export type MemberPage = NonNullable<Awaited<ReturnType<typeof loadMember>>>;
