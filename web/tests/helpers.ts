// Shared by the integration tests. They run against the gym_demo_test database, or the one named in
// TEST_DATABASE, rebuilt from the committed migrations at the start of every test file.
const DATABASE = process.env.TEST_DATABASE ?? "gym_demo_test";
if (!TEST_DATABASES.test(DATABASE)) {
  throw new Error(`The tests empty their database, so TEST_DATABASE must be gym_demo_test or start with gym_demo_test_, not "${DATABASE}".`);
}
process.env.DATABASE_URI = `postgres://localhost:5432/${DATABASE}`;
process.env.PAYLOAD_SECRET = "test-secret-not-used-anywhere-else";
process.env.DEMO_MODE = "false";
// The database on this machine is set to India time, which would hide SQL that forgets to ask for it.
process.env.PGOPTIONS ??= "-c TimeZone=UTC";

import { createLocalReq, getPayload, type Payload, type PayloadRequest } from "payload";
import type { User } from "../src/payload-types.ts";
import { contextOf, type Ctx } from "../src/server/actions.ts";
import { assertDemoDatabase } from "../src/server/db.ts";
import { TEST_DATABASES } from "../src/server/settings.ts";

export const PASSWORD = "test-password-1";

export type Role = User["role"];

export interface TestGym {
  id: string;
  users: Record<Role, User>;
  /** 1 month for 1,500 and 3 months for 4,000. */
  plans: { month: string; quarter: string };
}

let payloadPromise: Promise<Payload> | undefined;

/** Payload connected to the test database. */
export async function getTestPayload(): Promise<Payload> {
  payloadPromise ??= (async () => {
    const { default: config } = await import("../src/payload.config.ts");
    const payload = await getPayload({ config });
    // The tests send hundreds of requests that are meant to be refused. Each would print a stack trace.
    payload.logger.level = "fatal";
    return payload;
  })();
  return payloadPromise;
}

/** Every route the app adds under /api/gym/, whatever its method, such as "POST join" and "GET export/leads.csv". */
export async function gymRoutes(): Promise<string[]> {
  const payload = await getTestPayload();
  return payload.config.endpoints
    .filter(({ path }) => path.startsWith("/gym/"))
    .map(({ method, path }) => `${method.toUpperCase()} ${path.replace("/gym/", "")}`)
    .sort();
}

/** Drops everything in the test database and runs the migrations again. */
export async function resetDatabase(): Promise<Payload> {
  const payload = await getTestPayload();
  await assertDemoDatabase(payload, TEST_DATABASES);
  await payload.db.migrateFresh({ forceAcceptWarning: true });
  return payload;
}

/** A gym with one person in each role and two plans. Emails look like owner@<slug>.test. */
export async function createGym(payload: Payload, slug: string): Promise<TestGym> {
  const gym = await payload.create({
    collection: "gyms",
    data: { name: `${slug} gym`, receiptPrefix: slug.slice(0, 2).toUpperCase(), nextReceipt: 1 },
    overrideAccess: true,
  });
  const users = {} as Record<Role, User>;
  for (const role of ["owner", "manager", "trainer", "frontdesk"] as const) {
    users[role] = (await payload.create({
      collection: "users",
      data: { name: `${slug} ${role}`, email: `${role}@${slug}.test`, password: PASSWORD, role, gym: gym.id },
      overrideAccess: true,
    })) as User;
  }
  const plan = (name: string, months: number, price: number) =>
    payload.create({ collection: "plans", data: { gym: gym.id, name, months, price, active: true }, overrideAccess: true });
  const [month, quarter] = await Promise.all([plan("1 month", 1, 1500), plan("3 months", 3, 4000)]);
  return { id: gym.id, users, plans: { month: month.id, quarter: quarter.id } };
}

/** A request as this user, for calling the server functions directly. */
export async function requestAs(user: User): Promise<PayloadRequest> {
  const payload = await getTestPayload();
  return createLocalReq({ user: { ...user, collection: "users" } }, payload);
}

/** The context the server functions take, as this user at this moment. */
export async function contextAs(user: User, now: Date = new Date()): Promise<Ctx> {
  return contextOf(await requestAs(user), now);
}

/** Signs in through the REST API and returns the token. */
export async function login(email: string, password: string = PASSWORD): Promise<string> {
  const response = await api("POST", "/api/users/login", { body: { email, password } });
  const body = (await response.json()) as { token?: string };
  if (!body.token) throw new Error(`Login failed for ${email}: ${JSON.stringify(body)}`);
  return body.token;
}

const tokens = new Map<string, Promise<string>>();

/** A signed-in session for this person, kept for the rest of the file. */
export function tokenOf(user: User): Promise<string> {
  const token = tokens.get(user.id) ?? login(user.email);
  tokens.set(user.id, token);
  return token;
}

interface ApiOptions {
  token?: string;
  /** Sent as JSON, or as it is when it is already text. */
  body?: unknown;
  headers?: Record<string, string>;
}

/**
 * Calls the app's own API route handlers in this process, exactly as Next would:
 * /api/graphql goes to the GraphQL handler, everything else under /api to the REST handler,
 * which also serves the custom /api/gym/... endpoints.
 */
export async function api(method: "GET" | "POST" | "PATCH" | "DELETE", path: string, options: ApiOptions = {}): Promise<Response> {
  const { default: config } = await import("../src/payload.config.ts");
  const routes = await import("@payloadcms/next/routes");
  const headers = new Headers(options.headers);
  if (options.token) headers.set("Authorization", `JWT ${options.token}`);
  if (options.body !== undefined && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const request = new Request(`http://localhost:3310${path}`, {
    method,
    headers,
    body: options.body === undefined || typeof options.body === "string" ? options.body : JSON.stringify(options.body),
  });
  if (path === "/api/graphql") return routes.GRAPHQL_POST(config)(request);
  const slug = path.split("?")[0].replace(/^\/api\//, "").split("/");
  const handler = { GET: routes.REST_GET, POST: routes.REST_POST, PATCH: routes.REST_PATCH, DELETE: routes.REST_DELETE }[method];
  return handler(config)(request, { params: Promise.resolve({ slug }) });
}

/** The parts of a reply the tests look at. Which ones are there depends on the route. */
export interface Body {
  docs?: ({ id: string } & Record<string, unknown>)[];
  totalDocs?: number;
  doc?: { id: string } & Record<string, unknown>;
  error?: string;
  errors?: { message: string; extensions?: { statusCode?: number } }[];
  data?: Record<string, unknown> | null;
  [key: string]: unknown;
}

export interface Reply {
  status: number;
  /** The body exactly as sent, for looking for anything that should not be there. */
  text: string;
  body: Body;
}

/** The same call with the reply already read. */
export async function call(method: "GET" | "POST" | "PATCH" | "DELETE", path: string, options: ApiOptions = {}): Promise<Reply> {
  const response = await api(method, path, options);
  const text = await response.text();
  let body: Body = {};
  try {
    body = JSON.parse(text) as Body;
  } catch {
    // Not every route answers with JSON. The text is still there to check.
  }
  return { status: response.status, text, body };
}

/** Runs a GraphQL query or mutation as the holder of this token. */
export async function graphql(query: string, token?: string, variables?: Record<string, unknown>): Promise<Reply> {
  return call("POST", "/api/graphql", { token, body: { query, variables } });
}

interface Connection {
  query(text: string, values?: unknown[]): Promise<{ rows: unknown[] }>;
}

interface Pool extends Connection {
  connect(): Promise<Connection & { release(): void }>;
  end(): Promise<void>;
}

async function poolOf(): Promise<Pool> {
  return ((await getTestPayload()).db as unknown as { pool: Pool }).pool;
}

/** Reads or arranges rows directly, past every access rule. */
export async function sql<T = Record<string, unknown>>(text: string, values: unknown[] = []): Promise<T[]> {
  return (await (await poolOf()).query(text, values)).rows as T[];
}

/**
 * Sends these requests so that they really do overlap. Another connection first takes `lock`, which every one of them
 * will need. Each request is sent once the database says that the ones before it are waiting for that lock, in their own
 * transactions on their own connections. Then the lock is let go, and they get it in the order they are listed.
 * Fails if any of them never got that far. At most 8 fit in the pool.
 */
export async function atOnce<T>(lock: string, values: unknown[], requests: (() => Promise<T>)[]): Promise<T[]> {
  const gate = await (await poolOf()).connect();
  const replies: Promise<T>[] = [];
  const waiting = async () => {
    // Without this, a transaction keeps seeing only the connections that were open when it first looked.
    await gate.query("select pg_stat_clear_snapshot()");
    const { rows } = await gate.query("select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'");
    return (rows as { n: number }[])[0].n;
  };
  let reached = 0;
  await gate.query("begin");
  try {
    await gate.query(lock, values);
    for (const request of requests) {
      replies.push(request());
      for (let tries = 0; tries < 300 && reached < replies.length; tries += 1) {
        await new Promise((resolve) => setTimeout(resolve, 5));
        reached = await waiting();
      }
    }
  } finally {
    await gate.query("commit");
    gate.release();
  }
  const done = await Promise.all(replies);
  if (reached < requests.length) throw new Error(`Only ${reached} of ${requests.length} requests were waiting at the same moment.`);
  return done;
}

/** Close the database pool so the test process can exit. */
export async function shutdown(): Promise<void> {
  const payload = await getTestPayload();
  const pool = await poolOf();
  await payload.destroy();
  await pool.end();
}
