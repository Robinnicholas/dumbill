import type { CollectionBeforeOperationHook } from "payload";
import { gymIdOf } from "../access/gym.ts";
import { isUuid } from "../lib/uuid.ts";
import { dbOf, rows, sql, type Db } from "./db.ts";

// Who waits for whom. Everything that locks more than one row takes them in this order, so that two
// requests never hold what the other one needs:
// bulk edit, request id, lead, payment, member, phone number, gym.
// A staff account is never locked together with these. There it is the person first, then their sessions (see staff.ts).

/**
 * Requests that name the same request id or phone number in one gym, and bulk edits of the same collection, take turns
 * from here until they are saved.
 */
export async function takeTurns(db: Db, about: "bulk" | "request" | "phone", gymId: string, value: string): Promise<void> {
  await rows(db, sql`select pg_advisory_xact_lock(hashtextextended(${`${about} ${gymId} ${value}`}, 0))`);
}

/**
 * Payload saves an edit by writing back every field of the record as it read it a moment before, also the ones
 * nobody may edit. Without this lock, an edit that overlaps a payment would put the old receipt counter back, and
 * one that overlaps a renewal the old end date. Payload runs this hook inside the request's transaction and before
 * it reads the record, so an edit waits for the action, and then reads what the action left.
 *
 * "No key" lets others go on adding records that point at this one.
 */
export const lockBeforeUpdate: CollectionBeforeOperationHook = async ({ args, collection, operation, overrideAccess, req }) => {
  if (operation !== "update") return;
  const { id } = args as { id?: string };
  if (id !== undefined && !isUuid(id)) return;
  // Payload asks this only after the hook. Somebody who may not edit these records at all must not hold up others.
  if (!overrideAccess && !(await collection.access.update({ req, id }))) return;

  const db = await dbOf(req);
  const where = [sql`true`];
  if (req.user) where.push(sql`${sql.identifier(collection.slug === "gyms" ? "id" : "gym_id")} = ${gymIdOf(req.user)}::uuid`);
  // A bulk edit has no id. What it will match is known only later, so it waits for all of the gym's records.
  if (id !== undefined) where.push(sql`id = ${id}::uuid`);
  // It can still match a record added after that. Another bulk edit may hold that one and wait for the others.
  else if (req.user) await takeTurns(db, "bulk", gymIdOf(req.user), collection.slug);
  await rows(db, sql`select id from ${sql.identifier(collection.slug)} where ${sql.join(where, sql` and `)} order by id for no key update`);
};
