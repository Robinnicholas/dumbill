import { sql, type PostgresAdapter } from "@payloadcms/db-postgres";
import {
  commitTransaction,
  initTransaction,
  killTransaction,
  type Payload,
  type PayloadRequest,
} from "payload";
import { DEMO_DATABASES, isLocal } from "./settings.ts";

export { sql };

/** What raw SQL runs on: the open transaction, or the pool when there is none. */
export type Db = PostgresAdapter["drizzle"];
type Query = Parameters<Db["execute"]>[0];

function adapterOf(payload: Payload): PostgresAdapter {
  return payload.db as unknown as PostgresAdapter;
}

export async function dbOf(req: Pick<PayloadRequest, "payload" | "transactionID">): Promise<Db> {
  const adapter = adapterOf(req.payload);
  const id = await req.transactionID;
  return (id && adapter.sessions[id]?.db) || adapter.drizzle;
}

/** Runs one query and returns its rows. Values inside sql`` are always sent as bound parameters. */
export async function rows<T>(db: Db, query: Query): Promise<T[]> {
  const result = await db.execute(query);
  return result.rows as T[];
}

/** Everything inside is saved together, or not at all. */
export async function inTransaction<T>(req: PayloadRequest, work: (db: Db) => Promise<T>): Promise<T> {
  const started = await initTransaction(req);
  try {
    const result = await work(await dbOf(req));
    if (started) await commitTransaction(req);
    return result;
  } catch (error) {
    if (started) await killTransaction(req);
    throw error;
  }
}

/**
 * Stops anything that wipes or rebuilds data unless it is connected to one of the
 * demo databases on this machine. Call it before every reset, whatever DATABASE_URI says.
 */
export async function assertDemoDatabase(payload: Payload, allowed: RegExp = DEMO_DATABASES): Promise<string> {
  const { drizzle, poolOptions } = adapterOf(payload);
  const [{ name }] = await rows<{ name: string }>(drizzle, sql`select current_database() as name`);
  if (!allowed.test(name) || !isLocal(poolOptions.connectionString ?? "")) {
    throw new Error(`Refusing to touch database "${name}". Only gym_demo and the gym_demo_test databases on this machine may be emptied.`);
  }
  return name;
}
