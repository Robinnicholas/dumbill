import {
  APIError,
  killTransaction,
  type CollectionBeforeChangeHook,
  type CollectionBeforeLoginHook,
  type CollectionBeforeOperationHook,
  type Payload,
  type PayloadRequest,
} from "payload";
import { dbOf, inTransaction, rows, sql } from "./db.ts";

// What happens to the account of somebody who leaves. See the "Can sign in" field of src/collections/Users.ts.

export const refuseDelete: CollectionBeforeOperationHook = ({ operation }) => {
  if (operation !== "delete") return;
  throw new APIError('Staff cannot be deleted, because their name stays on past records. Switch off "Can sign in" on their page instead.', 403, undefined, true);
};

/** Ends every session of somebody who is switched off, so that the next click on any of their screens is refused. */
export const endSessions: CollectionBeforeChangeHook = ({ data, originalDoc }) => {
  const active = data.active === undefined ? originalDoc?.active : data.active;
  return active === true ? data : { ...data, sessions: [] };
};

/** Runs after the password was found to be right, when signing in and when setting a new password. */
export const refuseSwitchedOff: CollectionBeforeLoginHook = async ({ req, user }) => {
  const [account] = await rows<{ active: boolean | null }>(await dbOf(req), sql`select active from users where id = ${user.id}::uuid`);
  if (account?.active !== true) throw new APIError("This account has been switched off. Ask the gym's owner.", 403, undefined, true);
};

/**
 * Setting a new password writes the whole record back as Payload read it a moment before, and staying signed in the list
 * of sessions. Waiting here, before that read, for whatever is changing the same person keeps what it saved.
 */
export const lockBeforeRead: CollectionBeforeOperationHook = async ({ args, operation, req }) => {
  const { token } = (args as { data?: { token?: unknown } }).data ?? {};
  const who =
    operation === "refresh" && req.user
      ? sql`id = ${req.user.id}::uuid`
      : operation === "resetPassword" && typeof token === "string"
        ? sql`reset_password_token = ${token}`
        : null;
  if (who) await rows(await dbOf(req), sql`select id from users where ${who} for no key update`);
};

/**
 * Payload signs people in, keeps them signed in and signs them out by writing their whole record back as it read it a
 * moment before. Somebody switched off in that moment would be switched on again. It marks these writes by leaving
 * `updatedAt` empty. The write that ends new sessions after too many wrong passwords is the same, would also undo the
 * lock on the account, and comes without a request. Of all of them only the sessions are kept.
 */
export function writeOnlySessions(payload: Payload): void {
  const { db } = payload;
  const updateOne = db.updateOne.bind(db);
  db.updateOne = async (args) => {
    const { sessions, updatedAt } = args.data;
    if (args.collection !== "users" || !sessions || (updatedAt !== null && args.req)) return updateOne(args);

    const req = (args.req ?? { payload }) as PayloadRequest;
    try {
      return await inTransaction(req, async (session) => {
        // The person first and then their sessions, as an edit does it. Requests of one account take turns here.
        await rows(session, sql`select id from users where id = ${args.id}::uuid for no key update`);
        return updateOne({ ...args, req, data: { sessions, updatedAt } });
      });
    } catch (error) {
      // When signing in fails, Payload first takes the session out again, which fails as well once the database has
      // refused something, and then never closes the transaction. That would keep the connection for good.
      await killTransaction(req);
      throw error;
    }
  };
}
