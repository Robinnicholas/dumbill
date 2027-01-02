// Somebody who stops working at the gym. Nobody deletes their account, because their name stays on past records.
// The owner switches it off instead: from then on they can do nothing, and are offered for nothing new.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Payload } from "payload";
import { loadJoinChoices } from "../src/admin/members/choices.ts";
import { indiaDay } from "../src/lib/india.ts";
import * as actions from "../src/server/actions.ts";
import { dbOf, rows, sql as query } from "../src/server/db.ts";
import { type Fixture, joinBody, joinOne, newPhone, newRecord, ROLES, seedGym, snapshot } from "./fixtures.ts";
import { atOnce, call, contextAs, graphql, login, PASSWORD, requestAs, resetDatabase, type Role, shutdown, sql, tokenOf } from "./helpers.ts";

let payload: Payload;
let f: Fixture;
let owner: string;

before(async () => {
  payload = await resetDatabase();
  f = await seedGym(payload, "alpha");
  owner = await tokenOf(f.gym.users.owner);
});

after(shutdown);

/** A new colleague with a session of their own. */
async function hire(role: Role): Promise<{ id: string; email: string; token: string }> {
  const body: Record<string, unknown> = { ...newRecord("users", f), role };
  const made = await call("POST", "/api/users", { token: owner, body });
  assert.equal(made.status, 201, made.text);
  const email = body.email as string;
  return { id: made.body.doc!.id, email, token: await login(email) };
}

const change = (id: string, data: Record<string, unknown>, token = owner) => call("PATCH", `/api/users/${id}`, { token, body: data });
const isActive = async (id: string) => (await sql<{ active: boolean }>("select active from users where id = $1", [id]))[0].active;
const signIn = (email: string, password = PASSWORD) => call("POST", "/api/users/login", { body: { email, password } });
const staySignedIn = (token: string) => call("POST", "/api/users/refresh-token", { token });
const signOut = (token: string) => call("POST", "/api/users/logout", { token });
const canWork = async (token: string) => (await call("GET", "/api/members?limit=1", { token })).status === 200;

/** Asks for a new password, and gives the code that would be in the email. */
async function resetCode(email: string): Promise<string> {
  await call("POST", "/api/users/forgot-password", { body: { email } });
  const [{ code }] = await sql<{ code: string }>("select reset_password_token as code from users where email = $1", [email]);
  return code;
}
const resetPassword = (token: string) => call("POST", "/api/users/reset-password", { body: { token, password: "another-password-1" } });

describe("deleting a staff account", () => {
  it("is refused for everybody, with the way out, and changes nothing", async () => {
    const { id } = await hire("frontdesk");
    const trainer = f.gym.users.trainer.id;
    const was = await snapshot(f.gym.id);
    for (const role of ROLES) {
      const token = await tokenOf(f.gym.users[role]);
      for (const target of [id, trainer, f.gym.users[role].id]) {
        const replies = [
          await call("DELETE", `/api/users/${target}`, { token }),
          await call("DELETE", `/api/users?where[id][equals]=${target}`, { token }),
        ];
        for (const reply of replies) {
          assert.equal(reply.status, 403, reply.text);
          assert.match(reply.text, /Staff cannot be deleted.*Switch off/);
        }
        assert.match((await graphql(`mutation { deleteUser(id: "${target}") { id } }`, token)).text, /Staff cannot be deleted/);
      }
    }
    const now = await snapshot(f.gym.id);
    // Signing in above wrote to the accounts' own records, and nothing else may differ.
    assert.deepEqual({ ...now, users: now.users.length }, { ...was, users: was.users.length });
  });
});

describe("somebody who is switched off", () => {
  for (const role of ROLES) {
    it(`a ${role}'s session stops working at once, everywhere`, async () => {
      const { id, token } = await hire(role);
      const tries = async () => ({
        rest: (await call("GET", "/api/members?limit=1", { token })).status,
        own: (await call("PATCH", `/api/users/${id}`, { token, body: { name: "Still here" } })).status,
        graphql: (await graphql("{ Members(limit: 1) { totalDocs } }", token)).body.data?.Members ? 200 : 403,
        action: (await call("POST", "/api/gym/check-in", { token, body: { memberId: f.adult } })).status,
        signedIn: !!(await payload.auth({ headers: new Headers({ Authorization: `JWT ${token}` }) })).user,
      });
      assert.deepEqual(await tries(), { rest: 200, own: 200, graphql: 200, action: 200, signedIn: true });
      const off = await change(id, { active: false });
      assert.equal(off.status, 200, off.text);
      // `signedIn` is what the admin pages ask.
      assert.deepEqual(await tries(), { rest: 403, own: 403, graphql: 403, action: 401, signedIn: false });
    });
  }

  it("is refused even with a session that was somehow left behind", async () => {
    const { id, token } = await hire("manager");
    await sql("update users set active = false where id = $1", [id]);
    assert.equal((await call("GET", "/api/members?limit=1", { token })).status, 403);
    assert.equal((await call("GET", "/api/contacts?limit=1", { token })).status, 403);
    assert.equal((await call("POST", "/api/gym/check-in", { token, body: { memberId: f.adult } })).status, 401);
    assert.equal((await call("GET", "/api/gym/export/leads.csv", { token })).status, 403);
    assert.equal((await call("GET", "/api/access", { token })).body.canAccessAdmin ?? false, false);
  });

  it("cannot sign in, and can again once switched back on", async () => {
    const { id, email } = await hire("trainer");
    await change(id, { active: false });
    const refused = await signIn(email);
    assert.equal(refused.status, 403, refused.text);
    assert.match(refused.text, /switched off/);
    assert.equal(refused.body.token, undefined);
    assert.equal((await sql("select 1 from users_sessions where _parent_id = $1", [id])).length, 0, "no session was left");
    assert.equal((await call("POST", "/api/users/login", { body: { email, password: "wrong" } })).status, 401, "a wrong password learns nothing");
    await change(id, { active: true });
    assert.equal((await signIn(email)).status, 200);
  });

  it("an emptied field counts as switched off", async () => {
    const { id, email } = await hire("trainer");
    assert.equal((await change(id, { active: null })).status, 200);
    assert.equal((await signIn(email)).status, 403);
    assert.equal((await sql("select 1 from users_sessions where _parent_id = $1", [id])).length, 0);
  });

  it("cannot come in with a password reset either", async () => {
    const { id, email } = await hire("trainer");
    const code = await resetCode(email);
    await change(id, { active: false });
    const reset = await resetPassword(code);
    assert.equal(reset.status, 403, reset.text);
    assert.equal(reset.body.token, undefined);
  });

  // Payload signs people in and out by writing their whole record back as it read it a moment before.
  // Here the switch is thrown in that moment: the request has read the record, and waits to write the sessions.
  const SWITCH_OFF = `with off as (update users set active = false, role = 'frontdesk' where id = $1 returning id)
    select 1 from users_sessions where _parent_id = (select id from off) for update`;
  const WAYS: Record<string, (email: string, token: string) => Promise<unknown>> = {
    "signing in": (email) => signIn(email),
    "staying signed in": (_, token) => staySignedIn(token),
    "signing out": (_, token) => signOut(token),
    "changing their name": (_, token) => call("PATCH", "/api/users?where[name][exists]=true", { token, body: { name: "Same moment" } }),
  };
  async function assertOff(id: string, token: string): Promise<void> {
    const [account] = await sql("select active, role::text as role from users where id = $1", [id]);
    assert.deepEqual(account, { active: false, role: "frontdesk" });
    assert.equal(await canWork(token), false);
  }
  for (const [what, attempt] of Object.entries(WAYS)) {
    it(`stays off when that overlaps ${what}`, async () => {
      const { id, email, token } = await hire("trainer");
      await atOnce(SWITCH_OFF, [id], [() => attempt(email, token)]);
      await assertOff(id, token);
    });
  }

  it("stays off when that overlaps setting a new password", async () => {
    const { id, email, token } = await hire("trainer");
    const code = await resetCode(email);
    const [reset] = await atOnce(SWITCH_OFF, [id], [() => resetPassword(code)]);
    await assertOff(id, token);
    assert.equal(reset.status, 403, reset.text);
  });

  for (const first of ["the owner", "the new password"]) {
    it(`stays off when the owner saves that while they set a new password, ${first} first`, async () => {
      const { id, email, token } = await hire("manager");
      const code = await resetCode(email);
      const requests = [() => change(id, { active: false, role: "frontdesk" }), () => resetPassword(code)];
      const replies = await atOnce("select 1 from users where id = $1 for update", [id], first === "the owner" ? requests : requests.toReversed());
      const [saved, reset] = first === "the owner" ? replies : replies.toReversed();
      assert.equal(saved.status, 200, saved.text);
      await assertOff(id, token);
      assert.equal(reset.status, first === "the owner" ? 403 : 200);
      if (reset.body.token) assert.equal(await canWork(reset.body.token as string), false, "the session it opened is ended");
    });
  }

  it("stays off when that overlaps the wrong password that locks the account", async () => {
    const { id, email, token } = await hire("trainer");
    for (let n = 1; n <= 5; n += 1) await signIn(email, "wrong");
    await atOnce(SWITCH_OFF, [id], Array.from({ length: 5 }, () => () => signIn(email, "wrong")));
    await assertOff(id, token);
  });

  it("only the owner can do it, and not to themselves", async () => {
    const { id } = await hire("trainer");
    for (const role of ["manager", "frontdesk", "trainer"] as const) {
      assert.equal((await change(id, { active: false }, await tokenOf(f.gym.users[role]))).status, 403);
    }
    assert.equal(await isActive(id), true);

    const self = f.gym.users.owner.id;
    await change(self, { active: false });
    await call("PATCH", `/api/users?where[id][equals]=${self}`, { token: owner, body: { active: false } });
    await graphql(`mutation { updateUser(id: "${self}", data: { active: false }) { id } }`, owner);
    assert.equal(await isActive(self), true);
    assert.equal((await call("GET", "/api/members?limit=1", { token: owner })).status, 200);
  });
});

// Two tabs, or a front desk account on two computers.
describe("one account in several requests at the same moment", () => {
  const SESSIONS = "select 1 from users_sessions where _parent_id = $1 for update";

  /** Transactions still open although every request has its answer. Closes them: each one keeps a connection. */
  async function leftOpen(): Promise<number> {
    const stuck = await sql("select 1 from pg_stat_activity where datname = current_database() and state like 'idle in transaction%'");
    const { sessions } = payload.db as unknown as { sessions: Record<string, unknown> };
    for (const id of Object.keys(sessions)) await payload.db.rollbackTransaction(id);
    return stuck.length;
  }

  it("two that stay signed in both do", async () => {
    const { id, token } = await hire("frontdesk");
    const replies = await atOnce(SESSIONS, [id], [() => staySignedIn(token), () => staySignedIn(token)]);
    assert.deepEqual(replies.map((r) => r.status), [200, 200]);
    assert.equal(await canWork(token), true);
    assert.equal(await leftOpen(), 0);
  });

  it("two that sign in are both let in", async () => {
    const { id, email } = await hire("frontdesk");
    const replies = await atOnce(SESSIONS, [id], [() => signIn(email), () => signIn(email)]);
    assert.deepEqual(replies.map((r) => r.status), [200, 200]);
    assert.equal(await leftOpen(), 0);
  });

  for (const first of ["staying signed in", "signing out"]) {
    it(`one that signs out and one that stays signed in on another computer both get their way, ${first} first`, async () => {
      const { id, email, token } = await hire("frontdesk");
      const other = (await signIn(email)).body.token as string;
      const requests = [() => staySignedIn(other), () => signOut(token)];
      const replies = await atOnce(SESSIONS, [id], first === "signing out" ? requests.toReversed() : requests);
      assert.deepEqual(replies.map((r) => r.status), [200, 200]);
      assert.deepEqual([await canWork(other), await canWork(token)], [true, false]);
      assert.equal(await leftOpen(), 0);
    });
  }

  it("somebody who signs in stays in when another computer stays signed in at that moment", async () => {
    const { id, email, token } = await hire("frontdesk");
    const [signedIn] = await atOnce(SESSIONS, [id], [() => signIn(email), () => staySignedIn(token)]);
    assert.deepEqual([await canWork(signedIn.body.token as string), await canWork(token)], [true, true]);
  });

  it("signing in after a wrong password goes through while the owner saves a new password", async () => {
    const { id, email } = await hire("frontdesk");
    assert.equal((await signIn(email, "wrong")).status, 401);
    const replies = await atOnce(SESSIONS, [id], [() => signIn(email), () => change(id, { password: "another-password-1" })]);
    assert.deepEqual(replies.map((r) => r.status), [200, 200]);
    assert.equal((await signIn(email, "another-password-1")).status, 200);
    assert.equal(await leftOpen(), 0);
  });

  it("ten wrong passwords lock the account, also when the last five come together", async () => {
    const { id, email } = await hire("frontdesk");
    for (let n = 1; n <= 5; n += 1) assert.equal((await signIn(email, "wrong")).status, 401);
    const replies = await atOnce(
      "select 1 from users where id = $1 for update",
      [id],
      Array.from({ length: 5 }, () => () => signIn(email, "wrong")),
    );
    assert.deepEqual(replies.map((r) => r.status), [401, 401, 401, 401, 401]);
    assert.equal((await signIn(email)).status, 401);
    assert.equal(await leftOpen(), 0);
  });

  const FAILING: Record<string, ["afterLogin" | "afterRefresh" | "afterLogout", (who: { email: string; token: string }, code: string) => Promise<{ status: number }>]> = {
    "signing in": ["afterLogin", ({ email }) => signIn(email)],
    "setting a new password": ["afterLogin", (_, code) => resetPassword(code)],
    "staying signed in": ["afterRefresh", ({ token }) => staySignedIn(token)],
    "signing out": ["afterLogout", ({ token }) => signOut(token)],
  };
  for (const [what, [moment, attempt]] of Object.entries(FAILING)) {
    it(`gives its connection back when the database refuses something while ${what}`, async () => {
      const who = await hire("frontdesk");
      const code = await resetCode(who.email);
      const { hooks } = payload.collections.users.config;
      const usual = hooks[moment];
      hooks[moment] = [async ({ req }: { req: Parameters<typeof dbOf>[0] }) => void (await rows(await dbOf(req), query`select 1 / 0`))];
      try {
        assert.equal((await attempt(who, code)).status, 500);
      } finally {
        hooks[moment] = usual as never;
      }
      assert.equal(await leftOpen(), 0);
      assert.equal(await canWork(who.token), true);
    });
  }
});

describe("what somebody who left is still on", () => {
  it("they are not offered or accepted for anything new", async () => {
    const { id } = await hire("trainer");
    const desk = f.gym.users.frontdesk;
    const offered = async () => (await loadJoinChoices(payload, (await requestAs(desk)).user!)).trainers.some((trainer) => trainer.id === id);
    assert.equal(await offered(), true);
    await change(id, { active: false });
    assert.equal(await offered(), false);

    const attempts = {
      "a new member's trainer": await call("POST", "/api/gym/join", { token: owner, body: { ...joinBody(f.gym, "Late joiner"), trainerId: id } }),
      "another trainer": await call("PATCH", `/api/members/${f.adult}`, { token: owner, body: { trainer: id } }),
      "a new lead's owner": await call("POST", "/api/leads", { token: owner, body: { ...newRecord("leads", f), owner: id } }),
      "a new task": await call("POST", "/api/tasks", { token: owner, body: { ...newRecord("tasks", f), assignee: id } }),
    };
    for (const [what, reply] of Object.entries(attempts)) assert.equal(reply.status, 400, `${what}: ${reply.text}`);
  });

  it("their name stays on past records, and those records can still be edited", async () => {
    const { id } = await hire("trainer");
    const trainee = await joinOne(f, "trainee", { trainerId: id });
    const lead = (await call("POST", "/api/leads", { token: owner, body: { ...newRecord("leads", f), owner: id } })).body.doc!.id;
    const task = (await call("POST", "/api/tasks", { token: owner, body: { ...newRecord("tasks", f), assignee: id } })).body.doc!.id;
    await change(id, { active: false, name: "Gone Away" });

    for (const [path, field, data] of [
      [`members/${trainee}`, "trainer", { phone: newPhone() }],
      [`leads/${lead}`, "owner", { note: "called" }],
      [`tasks/${task}`, "assignee", { done: true }],
    ] as const) {
      // The edit form sends every field, also the ones nobody touched.
      const saved = await call("PATCH", `/api/${path}?depth=1`, { token: owner, body: { ...data, [field]: id } });
      assert.equal(saved.status, 200, saved.text);
      assert.equal((saved.body.doc![field] as { name: string }).name, "Gone Away");
    }
  });

  it("a member who asks for a call gets it from whoever noted it", async () => {
    const { id } = await hire("trainer");
    const memberId = await joinOne(f, "caller", { trainerId: id });
    await change(id, { active: false });
    const manager = f.gym.users.manager;
    await actions.recordOutcome(await contextAs(manager), { memberId, reply: "call-me" });
    const [task] = await sql<{ assignee_id: string; created_on: string }>("select assignee_id, created_on from tasks where member_id = $1", [memberId]);
    assert.deepEqual(task, { assignee_id: manager.id, created_on: indiaDay() });
  });
});
