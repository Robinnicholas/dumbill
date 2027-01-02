// What each role may do, as one table, checked through REST, GraphQL and the gym routes.
// Every row is tried by all four roles with the same request, so the roles that may
// do it prove that the others were refused for their role and nothing else.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import * as actions from "../src/server/actions.ts";
import { exists, type Fixture, forGraphql, joinBody, joinOne, newEdit, newPhone, newRecord, NO_BULK_EDIT, ROLES, seedGym, type Slug, SLUGS, snapshot, TYPE } from "./fixtures.ts";
import { call, contextAs, graphql, gymRoutes, PASSWORD, type Reply, resetDatabase, type Role, shutdown, sql, tokenOf } from "./helpers.ts";

const ALL: readonly Role[] = ROLES;
const DESK: readonly Role[] = ["owner", "manager", "frontdesk"];
const MONEY: readonly Role[] = ["owner", "manager"];
const HEALTH: readonly Role[] = ["owner", "manager", "trainer"];
const OWNER: readonly Role[] = ["owner"];
const NOBODY: readonly Role[] = [];

// "update" on users is about other people's accounts. Changing your own is tested further down.
const RULES: Record<Slug, Record<"read" | "create" | "update" | "delete", readonly Role[]>> = {
  members: { read: ALL, create: NOBODY, update: DESK, delete: NOBODY },
  leads: { read: ALL, create: DESK, update: DESK, delete: MONEY },
  payments: { read: DESK, create: NOBODY, update: NOBODY, delete: NOBODY },
  memberships: { read: DESK, create: NOBODY, update: NOBODY, delete: NOBODY },
  plans: { read: ALL, create: MONEY, update: MONEY, delete: NOBODY },
  attendance: { read: ALL, create: NOBODY, update: NOBODY, delete: NOBODY },
  contacts: { read: ALL, create: NOBODY, update: NOBODY, delete: NOBODY },
  pauses: { read: ALL, create: NOBODY, update: NOBODY, delete: NOBODY },
  measurements: { read: HEALTH, create: HEALTH, update: HEALTH, delete: MONEY },
  tasks: { read: ALL, create: ALL, update: ALL, delete: MONEY },
  users: { read: ALL, create: OWNER, update: OWNER, delete: NOBODY },
  gyms: { read: ALL, create: NOBODY, update: OWNER, delete: NOBODY },
};

const CALLERS = ["owner", "manager", "frontdesk", "trainer", "signed out"] as const;

// The whole policy of the app's own routes: what each caller is answered. 403 is "not your role", 401 "sign in first".
const POLICY: Record<string, readonly [owner: number, manager: number, frontdesk: number, trainer: number, signedOut: number]> = {
  //                          owner manager frontdesk trainer signed out
  "POST join":                [200,  200,    200,      403,    401],
  "POST renew":               [200,  200,    200,      403,    401],
  "POST payment":             [200,  200,    200,      403,    401],
  "POST refund":              [200,  200,    403,      403,    401],
  "POST pause":               [200,  200,    200,      403,    401],
  "POST resume":              [200,  200,    200,      403,    401],
  "POST check-in":            [200,  200,    200,      200,    401],
  "POST contact":             [200,  200,    200,      200,    401],
  "POST outcome":             [200,  200,    200,      200,    401],
  "GET export/payments.csv":  [200,  200,    403,      403,    401],
  "GET export/leads.csv":     [200,  200,    200,      403,    401],
};

/** What each POST is sent: about a member with money due, and their first payment. */
const BODIES: Record<string, (on: { member: string; payment: string }) => Record<string, unknown>> = {
  "POST join": () => joinBody(f.gym, "alpha joiner"),
  "POST renew": ({ member }) => ({ memberId: member, planId: f.gym.plans.month, paid: 100, method: "upi" }),
  "POST payment": ({ member }) => ({ memberId: member, amount: 100, method: "cash" }),
  "POST refund": ({ payment }) => ({ paymentId: payment }),
  "POST pause": ({ member }) => ({ memberId: member, days: 7 }),
  "POST resume": ({ member }) => ({ memberId: member }),
  "POST check-in": ({ member }) => ({ memberId: member }),
  "POST contact": ({ member }) => ({ memberId: member, kind: "week", channel: "message" }),
  "POST outcome": ({ member }) => ({ memberId: member, reply: "coming" }),
};

const REFUSALS: Record<number, string> = { 401: "Sign in first.", 403: "Your role cannot do this." };

let f: Fixture;
let tokens: Record<Role, string>;

before(async () => {
  const payload = await resetDatabase();
  f = await seedGym(payload, "alpha");
  tokens = {} as Record<Role, string>;
  for (const role of ROLES) tokens[role] = await tokenOf(f.gym.users[role]);
});

after(shutdown);

const code = (reply: Reply) => reply.body.errors?.[0]?.extensions?.statusCode;

/** A record nobody else uses, so each role gets its own to delete. */
async function spare(slug: Slug): Promise<string> {
  if (RULES[slug].create.length === 0) return f.ids[slug];
  const made = await call("POST", `/api/${slug}`, { token: tokens.owner, body: newRecord(slug, f) });
  assert.equal(made.status, 201, made.text);
  return made.body.doc!.id;
}

describe("the role table, through REST", () => {
  for (const slug of SLUGS) {
    const rules = RULES[slug];

    for (const role of ROLES) {
      it(`${role}: ${slug}`, async () => {
        const token = tokens[role];
        const may = (operation: keyof typeof rules) => rules[operation].includes(role);

        const list = await call("GET", `/api/${slug}?limit=0`, { token });
        const one = await call("GET", `/api/${slug}/${f.ids[slug]}`, { token });
        const count = await call("GET", `/api/${slug}/count`, { token });
        assert.deepEqual([list.status, one.status, count.status], may("read") ? [200, 200, 200] : [403, 403, 403], `read: ${list.text.slice(0, 300)}`);
        assert.equal((list.body.docs?.length ?? 0) > 0, may("read"));
        assert.equal(one.text.includes(f.ids[slug]), may("read"));

        const was = await snapshot(f.gym.id);
        const made = await call("POST", `/api/${slug}`, { token, body: newRecord(slug, f) });
        assert.equal(made.status, may("create") ? 201 : 403, `create: ${made.text}`);
        if (!may("create")) assert.deepEqual(await snapshot(f.gym.id), was);

        const edit = newEdit(slug);
        const changed = await call("PATCH", `/api/${slug}/${f.ids[slug]}`, { token, body: edit.data });
        // The fixture's staff record is the front desk's own account.
        const own = slug === "users" && role === "frontdesk";
        assert.equal(changed.status, may("update") || own ? 200 : 403, `update: ${changed.text}`);
        assert.equal(await edit.savedOn(f.ids[slug]), may("update") || own);

        const bulk = newEdit(slug);
        await call("PATCH", `/api/${slug}?where[id][equals]=${f.ids[slug]}`, { token, body: bulk.data });
        assert.equal(await bulk.savedOn(f.ids[slug]), (may("update") && !NO_BULK_EDIT.includes(slug)) || own, "bulk update");

        const id = await spare(slug);
        const removed = await call("DELETE", `/api/${slug}/${id}`, { token });
        assert.equal(removed.status, may("delete") ? 200 : 403, `delete: ${removed.text}`);
        assert.equal(await exists(slug, id), !may("delete"));
        const other = await spare(slug);
        await call("DELETE", `/api/${slug}?where[id][equals]=${other}`, { token });
        assert.equal(await exists(slug, other), !may("delete"), "bulk delete");
      });
    }
  }
});

describe("the role table, through GraphQL", () => {
  for (const slug of SLUGS) {
    const rules = RULES[slug];
    const type = TYPE[slug];
    const create = `mutation ($data: mutation${type}Input!) { create${type}(data: $data) { id } }`;
    const update = `mutation ($id: String!, $data: mutation${type}UpdateInput!) { update${type}(id: $id, data: $data) { id } }`;
    const remove = `mutation ($id: String!) { delete${type}(id: $id) { id } }`;

    for (const role of ROLES) {
      it(`${role}: ${slug}`, async () => {
        const token = tokens[role];
        /** Carried out if the role may, and otherwise refused for the role rather than for a mistake in the request. */
        const check = (reply: Reply, field: string, allowed: boolean) => {
          const value = reply.body.data?.[field];
          assert.equal(value !== null && value !== undefined, allowed, `${field}: ${reply.text.slice(0, 400)}`);
          if (!allowed) assert.equal(code(reply), 403, reply.text);
        };

        const may = (operation: keyof typeof rules) => rules[operation].includes(role);
        check(await graphql(`{ ${type}s(limit: 0) { totalDocs docs { id } } }`, token), `${type}s`, may("read"));
        check(await graphql(`{ count${type}s { totalDocs } }`, token), `count${type}s`, may("read"));
        check(await graphql(`{ ${type}(id: "${f.ids[slug]}") { id } }`, token), type, may("read"));

        check(await graphql(create, token, { data: forGraphql(slug, newRecord(slug, f)) }), `create${type}`, may("create"));

        const own = slug === "users" && role === "frontdesk";
        const edit = newEdit(slug);
        check(await graphql(update, token, { id: f.ids[slug], data: edit.data }), `update${type}`, may("update") || own);
        assert.equal(await edit.savedOn(f.ids[slug]), may("update") || own);

        const id = await spare(slug);
        check(await graphql(remove, token, { id }), `delete${type}`, may("delete"));
        assert.equal(await exists(slug, id), !may("delete"));
      });
    }
  }
});

describe("the policy of the gym routes", () => {
  it("names every route the app adds", async () => {
    assert.deepEqual(await gymRoutes(), Object.keys(POLICY).sort());
  });

  for (const [route, answers] of Object.entries(POLICY)) {
    const [method, path] = route.split(" ") as ["GET" | "POST", string];
    for (const [i, caller] of CALLERS.entries()) {
      it(`${route}, ${caller}: ${answers[i]}`, async () => {
        const member = await joinOne(f, "customer");
        if (path === "resume") await actions.pause(await contextAs(f.gym.users.owner), { memberId: member, days: 5 });
        const [payment] = await sql<{ id: string }>("select id from payments where member_id = $1", [member]);
        const token = caller === "signed out" ? undefined : tokens[caller];
        const body = BODIES[route]?.({ member, payment: payment.id });

        const was = await snapshot(f.gym.id);
        const reply = await call(method, `/api/gym/${path}`, { token, body });
        const now = await snapshot(f.gym.id);
        assert.equal(reply.status, answers[i], reply.text);
        if (answers[i] !== 200) assert.deepEqual(reply.body, { error: REFUSALS[answers[i]] });
        if (answers[i] === 200 && method === "POST") assert.notDeepEqual(now, was, "it was carried out");
        else assert.deepEqual(now, was, "nothing changed");
      });
    }
  }
});

describe("staff accounts", () => {
  const storedUser = async (id: string) => (await sql<{ role: Role; gym_id: string; name: string }>("select role::text as role, gym_id, name from users where id = $1", [id]))[0];
  const update = "mutation ($id: String!, $data: mutationUserUpdateInput!) { updateUser(id: $id, data: $data) { id } }";

  for (const role of ["manager", "frontdesk", "trainer"] as const) {
    it(`a ${role} can change their own name, but not their own role or gym`, async () => {
      const { id } = f.gym.users[role];
      const elsewhere = await sql<{ id: string }>("insert into gyms (name, receipt_prefix, next_receipt) values ('elsewhere', 'E', 1) returning id");
      const claim = { role: "owner", gym: elsewhere[0].id };

      const rest = await call("PATCH", `/api/users/${id}`, { token: tokens[role], body: { ...claim, name: "New name" } });
      assert.equal(rest.status, 200, rest.text);
      assert.deepEqual(await storedUser(id), { role, gym_id: f.gym.id, name: "New name" });

      await call("PATCH", `/api/users?where[id][equals]=${id}`, { token: tokens[role], body: { ...claim, name: "Bulk name" } });
      assert.deepEqual(await storedUser(id), { role, gym_id: f.gym.id, name: "Bulk name" });

      const gql = await graphql(update, tokens[role], { id, data: { ...claim, name: "Graph name" } });
      assert.ok(gql.body.data?.updateUser, gql.text);
      assert.deepEqual(await storedUser(id), { role, gym_id: f.gym.id, name: "Graph name" });
    });

    it(`a ${role} cannot unlock an account`, async () => {
      const body = { email: f.gym.users.trainer.email };
      assert.equal((await call("POST", "/api/users/unlock", { token: tokens[role], body })).status, 403);
      assert.equal((await call("POST", "/api/users/unlock", { token: tokens.owner, body })).status, 200);
    });
  }

  it("an owner changes other people's roles, but not their gym", async () => {
    const id = await spare("users");
    const [elsewhere] = await sql<{ id: string }>("select id from gyms where id <> $1 limit 1", [f.gym.id]);
    const reply = await call("PATCH", `/api/users/${id}`, { token: tokens.owner, body: { role: "trainer", gym: elsewhere.id } });
    assert.equal(reply.status, 200, reply.text);
    const now = await storedUser(id);
    assert.deepEqual([now.role, now.gym_id], ["trainer", f.gym.id]);
  });

  it("an owner cannot move themselves to another gym", async () => {
    const { id } = f.gym.users.owner;
    const [elsewhere] = await sql<{ id: string }>("select id from gyms where id <> $1 limit 1", [f.gym.id]);
    const rest = await call("PATCH", `/api/users/${id}`, { token: tokens.owner, body: { gym: elsewhere.id, name: "Rest name" } });
    assert.equal(rest.status, 200, rest.text);
    assert.deepEqual(await storedUser(id), { role: "owner", gym_id: f.gym.id, name: "Rest name" });
    await graphql(update, tokens.owner, { id, data: { gym: elsewhere.id, name: "Graph name" } });
    assert.deepEqual(await storedUser(id), { role: "owner", gym_id: f.gym.id, name: "Graph name" });
  });

  it("only an owner can make another owner", async () => {
    for (const role of ROLES) {
      const body: Record<string, unknown> = { ...newRecord("users", f), role: "owner" };
      const made = await call("POST", "/api/users", { token: tokens[role], body });
      assert.equal(made.status, role === "owner" ? 201 : 403, `${role}: ${made.text}`);
      assert.equal((await sql("select 1 from users where email = $1", [body.email])).length, role === "owner" ? 1 : 0);
    }
  });

  it("nobody can read a colleague's password hash or reset token, or work it out with a filter", async () => {
    const { id, email } = f.gym.users.owner;
    await call("POST", "/api/users/forgot-password", { body: { email } });
    const [secret] = await sql<Record<"hash" | "salt" | "token", string>>("select hash, salt, reset_password_token as token from users where id = $1", [id]);
    const read = await call("GET", `/api/users/${id}?showHiddenFields=true&overrideAccess=true&select[hash]=true&select[email]=true`, { token: tokens.trainer });
    assert.equal(read.body.email, email);
    const list = await call("GET", "/api/users?limit=0&showHiddenFields=true", { token: tokens.trainer });
    for (const value of Object.values(secret)) {
      assert.ok(value, "there is something to find");
      assert.ok(![read, list].some((reply) => reply.text.includes(value)));
    }
    for (const field of ["hash", "salt", "resetPasswordToken"]) {
      for (const path of ["users?where[", "users/count?where[", "members?where[trainer.", "tasks/count?where[assignee."]) {
        const guess = await call("GET", `/api/${path}${field}][exists]=true`, { token: tokens.trainer });
        assert.equal(guess.status, 400, `${path}${field}: ${guess.text}`);
        assert.match(guess.text, /cannot be queried/);
      }
      const sorted = await call("GET", `/api/users?sort=${field}`, { token: tokens.trainer });
      assert.equal(sorted.status, 400, sorted.text);
    }
  });

  /** A second owner, so the gym's own one stays as it is whatever happens. */
  async function secondOwner() {
    const body = { ...newRecord("users", f), email: `owner${newPhone()}@alpha.test`, role: "owner" };
    const made = await call("POST", "/api/users", { token: tokens.owner, body });
    const signedIn = await call("POST", "/api/users/login", { body: { email: body.email, password: PASSWORD } });
    return { id: made.body.doc!.id, token: signedIn.body.token as string };
  }

  it("an owner cannot change their own role", async () => {
    const attempts: Record<string, (id: string, token: string) => Promise<Reply>> = {
      rest: (id, token) => call("PATCH", `/api/users/${id}`, { token, body: { role: "trainer" } }),
      bulk: (id, token) => call("PATCH", `/api/users?where[id][equals]=${id}`, { token, body: { role: "trainer" } }),
      graphql: (id, token) => graphql(update, token, { id, data: { role: "trainer" } }),
    };
    const after: Record<string, Role> = {};
    for (const [way, attempt] of Object.entries(attempts)) {
      const { id, token } = await secondOwner();
      await attempt(id, token);
      after[way] = (await storedUser(id)).role;
    }
    assert.deepEqual(after, { rest: "owner", bulk: "owner", graphql: "owner" });
  });
});

describe("values nobody types in", () => {
  // Tried by the owner, who has the widest rights. Payload saves the rest of the
  // request and drops these, so each request also carries a field that must be saved.
  const claims: Partial<Record<Slug, (other: string) => Record<string, unknown>>> = {
    members: (other) => ({
      gym: other,
      plan: f.gym.plans.quarter,
      planEndsOn: "2099-01-01",
      dueAmount: 77,
      lastVisitOn: "2001-01-01",
      joinedOn: "2001-01-01",
      snoozedUntil: "2099-01-01",
    }),
    leads: (other) => ({ gym: other, member: f.adult, contactedOn: "2001-01-01", closedOn: "2001-01-01" }),
    gyms: () => ({ nextReceipt: 9000 }),
    plans: (other) => ({ gym: other }),
    tasks: (other) => ({ gym: other }),
    measurements: (other) => ({ gym: other }),
    users: (other) => ({ gym: other }),
  };

  for (const [slug, claim] of Object.entries(claims) as [Slug, (other: string) => Record<string, unknown>][]) {
    it(`${slug}: the gym and everything the server works out`, async () => {
      const id = f.ids[slug];
      const [other] = await sql<{ id: string }>("insert into gyms (name, receipt_prefix, next_receipt) values ('other', 'O', 1) returning id");
      const columns = Object.keys(claim("")).map((name) => name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`));
      const names = columns.map((name) => (["gym", "plan", "member"].includes(name) ? `${name}_id` : name));
      const stored = async () => (await sql(`select ${names.join(", ")} from ${slug} where id = $1`, [id]))[0];
      const was = await stored();

      const rest = newEdit(slug);
      const reply = await call("PATCH", `/api/${slug}/${id}`, { token: tokens.owner, body: { ...rest.data, ...claim(other.id) } });
      assert.equal(reply.status, 200, reply.text);
      assert.ok(await rest.savedOn(id), "the rest of the request was saved");
      assert.deepEqual(await stored(), was);

      const bulk = newEdit(slug);
      await call("PATCH", `/api/${slug}?where[id][equals]=${id}`, { token: tokens.owner, body: { ...bulk.data, ...claim(other.id) } });
      assert.equal(await bulk.savedOn(id), !NO_BULK_EDIT.includes(slug));
      assert.deepEqual(await stored(), was, "bulk update");

      const type = TYPE[slug];
      const gql = newEdit(slug);
      const mutation = `mutation ($id: String!, $data: mutation${type}UpdateInput!) { update${type}(id: $id, data: $data) { id } }`;
      const sent = await graphql(mutation, tokens.owner, { id, data: { ...gql.data, ...claim(other.id) } });
      assert.ok(await gql.savedOn(id), sent.text);
      assert.deepEqual(await stored(), was, "GraphQL");
    });
  }

  it("a new lead cannot arrive already linked to a member or already closed", async () => {
    const body = { ...newRecord("leads", f), member: f.adult, closedOn: "2001-01-01", contactedOn: "2001-01-01" };
    const made = await call("POST", "/api/leads", { token: tokens.owner, body });
    assert.equal(made.status, 201, made.text);
    const [row] = await sql("select member_id, closed_on, contacted_on from leads where id = $1", [made.body.doc!.id]);
    assert.deepEqual(row, { member_id: null, closed_on: null, contacted_on: null });
  });
});

describe("rules on leads and measurements", () => {
  it("a lead becomes joined only by joining", async () => {
    const id = await spare("leads");
    const stage = async () => (await sql<{ stage: string }>("select stage::text as stage from leads where id = $1", [id]))[0].stage;
    const joined = { stage: "joined", context: { converting: true }, converting: true };
    const token = tokens.owner;

    const one = await call("PATCH", `/api/leads/${id}?context[converting]=true`, { token, body: joined });
    // The refusal says where to do it instead.
    const where = /On the lead board, move this lead to Joined/;
    assert.equal(one.status, 400, one.text);
    assert.match(one.text, where);
    const many = await call("PATCH", `/api/leads?where[id][equals]=${id}`, { token, body: joined });
    assert.equal(many.status, 403, many.text);
    const gql = await graphql(`mutation { updateLead(id: "${id}", data: { stage: joined }) { id } }`, token);
    assert.equal(gql.body.data?.updateLead, null, gql.text);
    assert.equal(code(gql), 400);
    assert.match(gql.text, where);
    const made = await call("POST", "/api/leads", { token, body: { ...newRecord("leads", f), ...joined } });
    assert.equal(made.status, 400, made.text);
    assert.match(made.text, where);
    assert.equal(await stage(), "new");

    const contacted = await call("PATCH", `/api/leads/${id}`, { token, body: { stage: "contacted" } });
    assert.equal(contacted.status, 200, "other stages are open");
    const join = await call("POST", "/api/gym/join", { token, body: { ...joinBody(f.gym, "alpha convert"), leadId: id } });
    assert.equal(join.status, 200, join.text);
    assert.equal(await stage(), "joined");

    const back = await call("PATCH", `/api/leads/${id}`, { token, body: { stage: "contacted" } });
    assert.equal(back.status, 400, "and it stays joined");
    const again = await call("POST", "/api/gym/join", { token, body: { ...joinBody(f.gym, "alpha again"), leadId: id } });
    assert.equal(again.status, 409, again.text);
  });

  it("no body measurement is recorded for an under-18 member", async () => {
    for (const role of HEALTH) {
      const token = tokens[role];
      const body = newRecord("measurements", f);
      const refused = await call("POST", "/api/measurements", { token, body: { ...body, member: f.minor } });
      assert.equal(refused.status, 400, refused.text);
      assert.match(refused.text, /No body measurements for under-18s/);
      const made = await call("POST", "/api/measurements", { token, body });
      assert.equal(made.status, 201, made.text);
      const moved = await call("PATCH", `/api/measurements/${made.body.doc!.id}`, { token, body: { member: f.minor } });
      assert.equal(moved.status, 400, moved.text);
      const gql = await graphql(
        "mutation ($data: mutationMeasurementInput!) { createMeasurement(data: $data) { id } }",
        token,
        { data: { ...body, member: f.minor } },
      );
      assert.equal(gql.body.data?.createMeasurement, null, gql.text);
    }
    assert.equal((await sql("select 1 from measurements where member_id = $1", [f.minor])).length, 0);
  });

  it("a member's phone number stays unique in the gym when it is edited", async () => {
    const [minor] = await sql<{ phone: string }>("select phone from members where id = $1", [f.minor]);
    const edit = (phone: string) => call("PATCH", `/api/members/${f.adult}`, { token: tokens.frontdesk, body: { phone } });
    assert.equal((await edit(`+91 ${minor.phone}`)).status, 400);
    const free = newPhone();
    assert.equal((await edit(free)).status, 200);
    assert.equal((await sql<{ phone: string }>("select phone from members where id = $1", [f.adult]))[0].phone, free);
  });
});
