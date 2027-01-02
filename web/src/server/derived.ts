import { rows, sql, type Db } from "./db.ts";

/**
 * For a row of `memberships`, by its name in the query: it counts as one of the member's plans. A term that was
 * refunded before its first day never ran. It keeps its dates for the record, but it is not the member's plan and
 * covers no day.
 */
export function termCounts(term: string) {
  const row = sql.identifier(term);
  return sql`(${row}.cancelled_on is null or ${row}.cancelled_on >= ${row}.starts_on)`;
}

export const TERM_COUNTS = termCounts("t");

/**
 * Works out the member fields that lists sort and filter on, from the records
 * they summarise. This is the one definition of "money due":
 * for each plan term that was not cancelled, price less discount less everything
 * paid towards it (refunds count against it), never below zero.
 *
 * Pass a member id after changing one member, or null to redo the whole gym.
 */
export async function refreshMembers(db: Db, gymId: string, memberId: string | null): Promise<void> {
  await rows(
    db,
    sql`
    update members m
    set plan_id = latest.plan_id,
        plan_ends_on = latest.ends_on,
        due_amount = coalesce(dues.amount, 0),
        last_visit_on = visits.day
    from members target
    left join lateral (
      select t.plan_id, t.ends_on
      from memberships t
      where t.member_id = target.id and ${TERM_COUNTS}
      order by t.ends_on desc, t.starts_on desc
      limit 1
    ) latest on true
    left join lateral (
      select sum(greatest(t.price - t.discount - coalesce(paid.amount, 0), 0)) as amount
      from memberships t
      left join lateral (
        select sum(p.amount) as amount from payments p where p.membership_id = t.id
      ) paid on true
      where t.member_id = target.id and t.cancelled_on is null
    ) dues on true
    left join lateral (
      select max(a.day) as day from attendance a where a.member_id = target.id
    ) visits on true
    where m.id = target.id
      and target.gym_id = ${gymId}
      and (${memberId}::uuid is null or target.id = ${memberId}::uuid)`,
  );
}
