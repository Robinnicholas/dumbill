import { getPayload } from "payload";
import config from "../payload.config.ts";
import { dbOf, rows, sql } from "../server/db.ts";
import { seedDemo } from "./run.ts";

// pnpm seed: rebuilds the demo from nothing and prints what is in it.

const payload = await getPayload({ config });
try {
  await seedDemo(payload);
  const db = await dbOf({ payload, transactionID: undefined });
  const counts = await rows(
    db,
    sql`select g.name as gym,
               (select count(*)::int from members where gym_id = g.id) as members,
               (select count(*)::int from leads where gym_id = g.id) as leads,
               (select count(*)::int from memberships where gym_id = g.id) as "plan terms",
               (select count(*)::int from payments where gym_id = g.id) as payments,
               (select count(*)::int from attendance where gym_id = g.id) as "check-ins",
               (select count(*)::int from contacts where gym_id = g.id) as "follow-ups"
        from gyms g order by g.created_at`,
  );
  console.table(counts);
} finally {
  await payload.destroy();
}
