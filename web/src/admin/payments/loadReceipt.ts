import type { Payload, Where } from "payload";
import { DESK_ROLES, gymIdOf, hasRole } from "../../access/gym.ts";
import { isUuid } from "../../lib/uuid.ts";
import type { Member, Membership, Payment, Plan, User } from "../../payload-types.ts";

/**
 * Everything a receipt says, by payment id or receipt number. Null for a receipt of another gym,
 * one that does not exist, and a role that may not read payments.
 */
export async function loadReceipt(payload: Payload, user: User, key: string) {
  if (!key || !hasRole(user, DESK_ROLES)) return null;
  const asUser = { collection: "payments", overrideAccess: false, user } as const;
  const where: Where = isUuid(key) ? { id: { equals: key } } : { receiptNumber: { equals: key } };
  const found = await payload.find({ ...asUser, where, limit: 1, depth: 2 });
  const [payment] = found.docs;
  if (!payment) return null;
  const term = payment.membership as Membership | null | undefined;

  const [gym, refunds, onTerm] = await Promise.all([
    payload.findByID({ collection: "gyms", id: gymIdOf(user), depth: 0, overrideAccess: false, user }),
    payload.find({ ...asUser, where: { refundOf: { equals: payment.id } }, limit: 1, depth: 0 }),
    term ? payload.find({ ...asUser, where: { membership: { equals: term.id } }, select: { amount: true }, depth: 0, pagination: false }) : null,
  ]);
  const paid = (onTerm?.docs ?? []).reduce((sum, { amount }) => sum + amount, 0);

  return {
    gym,
    payment,
    member: payment.member as Member,
    receivedBy: payment.receivedBy as User | null | undefined,
    /** The payment that this one gives back. */
    original: payment.refundOf as Payment | null | undefined,
    /** The refund of this payment. */
    givenBack: refunds.docs.at(0),
    term: term
      ? {
          plan: (term.plan as Plan).name,
          startsOn: term.startsOn,
          endsOn: term.endsOn,
          cancelledOn: term.cancelledOn ?? null,
          due: term.cancelledOn ? 0 : Math.max(0, term.price - term.discount - paid),
          /** What the gym holds from the other payments on this plan, less what was refunded. */
          otherPaid: paid - payment.amount,
        }
      : null,
  };
}

export type ReceiptData = NonNullable<Awaited<ReturnType<typeof loadReceipt>>>;
