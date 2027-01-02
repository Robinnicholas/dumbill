import type { Endpoint, PayloadRequest } from "payload";
import { gym as site } from "../config/gym.ts";
import { cleanPhone } from "../lib/actions.ts";
import { GOALS } from "../lib/goals.ts";
import { indiaDay } from "../lib/india.ts";
import type { Day } from "../lib/types.ts";
import { inTransaction, rows, sql, type Db } from "./db.ts";
import { oneOf, record, Refused, text } from "./input.ts";
import { takeTurns } from "./locks.ts";
import { whoHasPhone } from "./phones.ts";

// The free-session form on the public website. Anybody can send it, so it does one thing only: it puts somebody on the
// call list of the gym this website belongs to, as a new lead or, when a member has the number, as a call-back. It gives
// the same answer whether or not the number is known already, so that nobody can use it to find out who trains here.

/** Somebody who fills the form in by machine gets this far in one day. No gym gets as many real requests. */
export const MOST_A_DAY = 100;

const CALL_BACK = "Asked for a free session on the website.";

const CALL_US = `We could not take this down. Please call us on ${site.phone}.`;

/** The gym of this website: the only one there is, or the one that has the website's name. */
async function gymOfWebsite(db: Db): Promise<string | null> {
  const gyms = await rows<{ id: string; named: boolean }>(
    db,
    sql`select id, lower(trim(name)) = lower(${site.name}) as named from gyms`,
  );
  const named = gyms.filter((gym) => gym.named);
  if (named.length === 1) return named[0].id;
  return gyms.length === 1 ? gyms[0].id : null;
}

/**
 * A name ends up in the WhatsApp message that the desk sends, and the visitor also chose the number it goes to. So only
 * what names are made of gets through: letters of any script, and never a link or a second line.
 */
function visitorsName(value: unknown): string {
  const name = text(value, "Your name", 80).replace(/\./g, ". ").replace(/\s+/g, " ").trim();
  if (!/^[\p{L}\p{M}\u200c\u200d.'’ -]+$/u.test(name)) throw new Refused(400, "Enter your name in letters only.");
  return name;
}

export async function askForTrial(req: PayloadRequest, input: unknown, today: Day = indiaDay()): Promise<{ ok: true }> {
  // Whoever sends this is a visitor, also when they are signed in to the back office of some gym.
  req.user = null;
  const body = record(input);
  const name = visitorsName(body.name);
  const phone = cleanPhone(text(body.phone, "Your phone number", 30));
  if (!phone) throw new Refused(400, "Check your phone number. It needs 10 digits.");
  const goal = oneOf(body.goal, "Your goal", GOALS);

  return inTransaction(req, async (db) => {
    const gym = await gymOfWebsite(db);
    if (!gym) {
      req.payload.logger.error(`The website's form found no gym called "${site.name}". Use the same name in Gym settings and in src/config/gym.ts.`);
      throw new Refused(409, CALL_US);
    }
    await takeTurns(db, "request", gym, "website");
    const [{ count }] = await rows<{ count: number }>(
      db,
      sql`select count(*)::int as count from leads where gym_id = ${gym}::uuid and source = 'website' and enquired_on = ${today}`,
    );
    if (count >= MOST_A_DAY) throw new Refused(409, CALL_US);

    // Lead and member before the phone number, as locks.ts says: somebody at the desk may be joining this lead right now.
    await rows(db, sql`select id from leads where gym_id = ${gym}::uuid and phone = ${phone} and stage in ('new', 'contacted', 'trial') for update`);
    const [member] = await rows<{ id: string; trainer: string }>(
      db,
      sql`select id, trainer_id as trainer from members where gym_id = ${gym}::uuid and phone = ${phone} for update`,
    );
    if (await whoHasPhone(req, gym, phone)) {
      if (member) await callBack(req, db, gym, member, today);
      // A lead who asks again is waiting for a call again.
      await rows(
        db,
        sql`update leads set follow_up_on = ${today}, updated_at = now()
            where gym_id = ${gym}::uuid and phone = ${phone} and stage in ('new', 'contacted') and follow_up_on > ${today}`,
      );
      return { ok: true };
    }
    await req.payload.create({
      collection: "leads",
      data: { gym, name, phone, goal, source: "website", stage: "new", enquiredOn: today },
      req,
      overrideAccess: true,
    });
    return { ok: true };
  });
}

/** Puts a member on the follow-up list, unless a call-back is waiting for them already. */
async function callBack(req: PayloadRequest, db: Db, gym: string, member: { id: string; trainer: string }, today: Day): Promise<void> {
  const waiting = await rows(db, sql`select 1 from tasks where member_id = ${member.id}::uuid and not coalesce(done, false)`);
  if (waiting.length > 0) return;
  // For their trainer. Once that one has left, the owner takes it on.
  const [who] = await rows<{ id: string }>(
    db,
    sql`select id from users where gym_id = ${gym}::uuid and active and (id = ${member.trainer}::uuid or role = 'owner')
        order by id = ${member.trainer}::uuid desc, created_at limit 1`,
  );
  await req.payload.create({
    collection: "tasks",
    data: { gym, member: member.id, text: CALL_BACK, assignee: who.id, createdOn: today, done: false },
    req,
    overrideAccess: true,
  });
}

/** POST /api/website/trial with a JSON body. Needs no login. */
export const websiteEndpoint: Endpoint = {
  path: "/website/trial",
  method: "post",
  handler: async (req) => {
    try {
      return Response.json(await askForTrial(req, await req.json?.().catch(() => null)));
    } catch (error) {
      if (error instanceof Refused) return Response.json({ error: error.message }, { status: error.status });
      req.payload.logger.error({ err: error, msg: "The website's form failed." });
      return Response.json({ error: CALL_US }, { status: 500 });
    }
  },
};
