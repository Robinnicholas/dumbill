import type { PayloadRequest } from "payload";
import { dbOf, rows, sql } from "./db.ts";
import { takeTurns } from "./locks.ts";

/**
 * Who in this gym has the number already: a member, or a lead that is still open. Whoever may add
 * one of them may be told the name. Pass the id of the member or lead that is asking for it.
 *
 * Requests about one number take turns until they are saved, so that two desks adding it at the same moment
 * get a name as well, and not the database's own refusal.
 */
export async function whoHasPhone(req: PayloadRequest, gymId: string, phone: string, asking?: string): Promise<string | null> {
  const db = await dbOf(req);
  await takeTurns(db, "phone", gymId, phone);
  const [holder] = await rows<{ name: string }>(
    db,
    sql`select name from (
          select id, name from members where gym_id = ${gymId}::uuid and phone = ${phone}
          union all
          select id, name from leads where gym_id = ${gymId}::uuid and phone = ${phone} and stage in ('new', 'contacted', 'trial')
        ) holder
        where id is distinct from ${asking ?? null}::uuid
        limit 1`,
  );
  return holder?.name ?? null;
}
