import { createHash } from "node:crypto";
import type { Ctx } from "./actions.ts";
import { rows, sql, type Db } from "./db.ts";
import { Refused, text } from "./input.ts";
import { takeTurns } from "./locks.ts";
import type { Day } from "../lib/types.ts";

// A dialog makes one id when it opens and sends it with every press of its button. When the connection drops after
// something was saved, the second press finds here what the first one saved, and nothing is saved twice.

/** What is stored with a plan term and its payment. */
export interface RequestMark {
  requestId?: string;
  requestDetails?: string;
}

/** What the first press saved. */
interface Saved {
  member: string;
  /** Null when no plan was sold. */
  endsOn: Day | null;
  payment: string | null;
  receiptNumber: string | null;
}

export function markOf(action: string, body: Record<string, unknown>): RequestMark {
  if (body.requestId === undefined) return {};
  const requestId = text(body.requestId, "Request id", 64);
  const requestDetails = createHash("sha256").update(JSON.stringify([action, body])).digest("hex");
  return { requestId, requestDetails };
}

/** Call this before taking any other lock: a second press waits here until the first is saved or refused. */
export async function savedBefore(db: Db, ctx: Ctx, mark: RequestMark): Promise<Saved | undefined> {
  if (!mark.requestId) return undefined;
  await takeTurns(db, "request", ctx.gymId, mark.requestId);
  const ofRequest = sql`gym_id = ${ctx.gymId} and request_id = ${mark.requestId}`;
  const [saved] = await rows<Saved & { details: string }>(
    db,
    sql`select coalesce(t.member_id, p.member_id) as member, t.ends_on as "endsOn", p.id as payment, p.receipt_number as "receiptNumber",
               coalesce(t.request_details, p.request_details) as details
        from (select * from memberships where ${ofRequest}) t
        full join (select * from payments where ${ofRequest}) p on true`,
  );
  if (saved && saved.details !== mark.requestDetails) {
    throw new Refused(409, "This was already saved with other details. Close this window and check the member's page.");
  }
  return saved;
}
