// Two gyms share one database. Nobody in gym A may see or change anything in gym B,
// and nobody who is not signed in may see or change anything at all.
// Beside every refusal is the same request from someone who is allowed to make it.
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import type { Payload } from "payload";
import {
  assertNoLeak,
  countRows,
  exists,
  type Fixture,
  forGraphql,
  joinBody,
  joinOne,
  newEdit,
  newPhone,
  newRecord,
  NO_BULK_EDIT,
  ROLES,
  secretsOf,
  seedGym,
  type Slug,
  SLUGS,
  snapshot,
  TYPE,
} from "./fixtures.ts";
import { call, contextAs, graphql, gymRoutes, login, PASSWORD, type Reply, requestAs, resetDatabase, shutdown, sql, tokenOf } from "./helpers.ts";
import { loadMember } from "../src/admin/members/loadMember.ts";
import * as actions from "../src/server/actions.ts";

let payload: Payload;
let a: Fixture;
let b: Fixture;
/** The owner has the widest rights, so an owner is the strongest attacker. */
let ownerA: string;
let ownerB: string;

before(async () => {
  payload = await resetDatabase();
  a = await seedGym(payload, "alpha");
  // A different number of rows, so a count of the wrong gym cannot pass for the right one.
  b = await seedGym(payload, "bravo", 2);
  ownerA = await tokenOf(a.gym.users.owner);
  ownerB = await tokenOf(b.gym.users.owner);
});

after(shutdown);

// What an owner may do through Payload's own routes. Everything else has its own server function.
const CREATABLE: readonly Slug[] = ["leads", "plans", "measurements", "tasks", "users"];
const UPDATABLE: readonly Slug[] = ["members", "leads", "plans", "measurements", "tasks", "users", "gyms"];
const DELETABLE: readonly Slug[] = ["leads", "measurements", "tasks"];

type Method = Parameters<typeof call>[0];

function query(params: Record<string, string>): string {
  return `?${new URLSearchParams(params)}`;
}

/** A request from gym A's owner. Whatever it is answered with, it may not give gym B away. */
async function fromA(method: Method, path: string, body?: unknown, token = ownerA): Promise<Reply> {
  const reply = await call(method, path, { token, body });
  assertNoLeak(await secretsOf(b), reply.text, `${method} ${decodeURIComponent(path.replaceAll("+", " "))} ${JSON.stringify(body)}`);
  return reply;
}

async function gqlFromA(text: string, variables?: Record<string, unknown>, token = ownerA): Promise<Reply> {
  const reply = await graphql(text, token, variables);
  assertNoLeak(await secretsOf(b), reply.text, `${text} ${JSON.stringify(variables)}`);
  return reply;
}

/** Runs `attack` and proves that not one stored row of gym B is different afterwards. */
async function leavesBAlone(attack: () => Promise<void>): Promise<void> {
  const was = await snapshot(b.gym.id);
  await attack();
  assert.deepEqual(await snapshot(b.gym.id), was, "a row of gym B changed");
}

/** The record to attack: one that gym B's owner can also delete, where the collection allows that. */
async function targetInB(slug: Slug): Promise<string> {
  if (!DELETABLE.includes(slug)) return b.ids[slug];
  const made = await call("POST", `/api/${slug}`, { token: ownerB, body: newRecord(slug, b) });
  assert.equal(made.status, 201, made.text);
  return made.body.doc!.id;
}

describe("what the tests cover", () => {
  it("is every collection and every gym route in the config", async () => {
    const own = payload.config.collections.map((c) => c.slug).filter((slug) => !slug.startsWith("payload-"));
    assert.deepEqual([...own].sort(), [...SLUGS].sort());
    assert.deepEqual(await gymRoutes(), [...new Set(ROUTES.map(({ path }) => `POST ${path}`)), ...EXPORTS.map((path) => `GET ${path}`)].sort());
  });

  it("needs no version or draft routes, because no collection keeps them", () => {
    assert.deepEqual(payload.config.collections.filter((c) => c.versions).map((c) => c.slug), []);
  });
});

describe("gym A cannot read gym B through REST", () => {
  for (const slug of SLUGS) {
    const gymField = slug === "gyms" ? "id" : "gym";

    it(`${slug}: lists and counts`, async () => {
      const mine = await countRows(slug, a.gym.id);
      const theirs = await countRows(slug, b.gym.id);
      assert.ok(mine > 0 && theirs > 0, "both gyms have rows to find");

      const ownRows: Record<string, string>[] = [
        { limit: "0", depth: "4" },
        { limit: "0", depth: "0", sort: "-createdAt", "select[id]": "true" },
        { limit: "0", draft: "true", trash: "true", overrideAccess: "true", showHiddenFields: "true" },
        { limit: "0", [`where[or][0][${gymField}][equals]`]: b.gym.id, "where[or][1][id][exists]": "true" },
      ];
      for (const params of ownRows) {
        const reply = await fromA("GET", `/api/${slug}${query(params)}`);
        assert.equal(reply.status, 200, reply.text);
        assert.equal(reply.body.totalDocs, mine, JSON.stringify(params));
        assert.equal(reply.body.docs?.length, mine);
      }

      const otherRows: Record<string, string>[] = [
        { [`where[${gymField}][equals]`]: b.gym.id },
        { [`where[${gymField}][in]`]: b.gym.id, overrideAccess: "true" },
        { [`where[${gymField}][not_equals]`]: a.gym.id },
        { "where[id][equals]": b.ids[slug] },
      ];
      for (const params of otherRows) {
        const reply = await fromA("GET", `/api/${slug}${query(params)}`);
        assert.equal(reply.body.totalDocs, 0, JSON.stringify(params));
        assert.deepEqual(reply.body.docs, []);
        const count = await fromA("GET", `/api/${slug}/count${query(params)}`);
        assert.equal(count.body.totalDocs, 0);
        const allowed = await call("GET", `/api/${slug}${query(params)}`, { token: ownerB });
        assert.ok(allowed.body.totalDocs! > 0, `gym B's owner finds rows with ${JSON.stringify(params)}`);
      }

      assert.equal((await fromA("GET", `/api/${slug}/count`)).body.totalDocs, mine);
      assert.equal((await call("GET", `/api/${slug}/count`, { token: ownerB })).body.totalDocs, theirs);
    });

    it(`${slug}: a long query sent as a POST`, async () => {
      const send = (token: string) =>
        call("POST", `/api/${slug}`, {
          token,
          headers: { "X-Payload-HTTP-Method-Override": "GET", "Content-Type": "application/x-www-form-urlencoded" },
          body: query({ [`where[${gymField}][equals]`]: b.gym.id, limit: "0" }).slice(1),
        });
      const refused = await send(ownerA);
      assert.equal(refused.body.totalDocs, 0, refused.text);
      assertNoLeak(await secretsOf(b), refused.text, b.gym.id);
      assert.equal((await send(ownerB)).body.totalDocs, await countRows(slug, b.gym.id));
    });

    it(`${slug}: one record by its id`, async () => {
      const id = b.ids[slug];
      const nobody = randomUUID();
      for (const path of [`/${id}`, `/${id}?depth=4&overrideAccess=true`, `/${id}?draft=true&trash=true`]) {
        const reply = await fromA("GET", `/api/${slug}${path}`);
        assert.equal(reply.status, 404, `${path}: ${reply.text}`);
        const unknown = await fromA("GET", `/api/${slug}${path.replace(id, nobody)}`);
        assert.equal(reply.text, unknown.text, "the same answer as for an id that does not exist");
      }
      // Payload answers 200 here, so what counts is that no right over the record is offered.
      const rights = (reply: Reply) => ["read", "update", "delete"].filter((right) => reply.body[right]);
      assert.deepEqual(rights(await fromA("POST", `/api/${slug}/access/${id}`)), []);
      assert.ok(rights(await call("POST", `/api/${slug}/access/${id}`, { token: ownerB })).includes("read"));

      assert.equal((await fromA("GET", `/api/${slug}/${a.ids[slug]}?depth=4`)).body.id, a.ids[slug]);
      assert.equal((await call("GET", `/api/${slug}/${id}`, { token: ownerB })).body.id, id);
    });
  }

  it("lists stay inside the gym for every role, not only the owner", async () => {
    // The role tests say why these are closed. Every other list has to hold gym A's rows and no more.
    const closed: string[] = [];
    for (const role of ROLES) {
      const token = await tokenOf(a.gym.users[role]);
      for (const slug of SLUGS) {
        const reply = await fromA("GET", `/api/${slug}?limit=0&depth=4`, undefined, token);
        if (reply.status === 403) closed.push(`${role} ${slug}`);
        else assert.equal(reply.body.totalDocs, await countRows(slug, a.gym.id), `${role} ${slug}`);
      }
    }
    assert.deepEqual(closed, ["frontdesk measurements", "trainer payments", "trainer memberships"]);
  });

  // Asking for the records of one of gym B's people or plans, by id. `plan` and `trainer` on payments,
  // plan terms and check-ins are not stored there: Payload reads them through another record.
  const RELATED: [Slug, string, (f: Fixture) => string][] = [
    ["members", "trainer", (f) => f.gym.users.trainer.id],
    ["members", "plan", (f) => f.gym.plans.month],
    ["leads", "owner", (f) => f.gym.users.frontdesk.id],
    ["payments", "member", (f) => f.adult],
    ["payments", "membership", (f) => f.ids.memberships],
    ["payments", "receivedBy", (f) => f.gym.users.frontdesk.id],
    ["payments", "plan", (f) => f.gym.plans.month],
    ["payments", "trainer", (f) => f.gym.users.trainer.id],
    ["memberships", "member", (f) => f.adult],
    ["memberships", "plan", (f) => f.gym.plans.month],
    ["memberships", "trainer", (f) => f.gym.users.trainer.id],
    ["attendance", "member", (f) => f.adult],
    ["attendance", "plan", (f) => f.gym.plans.month],
    ["attendance", "trainer", (f) => f.gym.users.trainer.id],
    ["contacts", "member", (f) => f.adult],
    ["contacts", "by", (f) => f.gym.users.trainer.id],
    ["pauses", "member", (f) => f.resting],
    ["measurements", "member", (f) => f.adult],
    ["tasks", "member", (f) => f.adult],
    ["tasks", "assignee", (f) => f.gym.users.trainer.id],
  ];
  for (const [slug, field, idIn] of RELATED) {
    it(`${slug}: of a ${field} in gym B`, async () => {
      const path = (f: Fixture, route = "") => `/api/${slug}${route}${query({ [`where[${field}][equals]`]: idIn(f) })}`;
      assert.equal((await fromA("GET", path(b))).body.totalDocs, 0);
      assert.equal((await fromA("GET", path(b, "/count"))).body.totalDocs, 0);
      assert.ok((await fromA("GET", path(a))).body.totalDocs! > 0, "the same filter finds gym A's own");
      assert.ok((await call("GET", path(b), { token: ownerB })).body.totalDocs! > 0, "and gym B's owner finds theirs");
    });
  }

  it("a receipt number finds the receipt of one's own gym, even when both gyms have that number", async () => {
    // What the receipt page does with the number in its address.
    const find = async (number: string, token = ownerA) =>
      (await call("GET", `/api/payments${query({ "where[receiptNumber][equals]": number, depth: "2" })}`, { token })).body.docs!.map((doc) => doc.id);
    const [theirs] = await sql<{ id: string; receipt_number: string }>("select id, receipt_number from payments where id = $1", [b.ids.payments]);
    const [mine] = await sql<{ id: string; receipt_number: string }>("select id, receipt_number from payments where id = $1", [a.ids.payments]);
    assert.deepEqual(await find(theirs.receipt_number), []);
    assert.deepEqual(await find(theirs.receipt_number, ownerB), [theirs.id]);
    await sql("update payments set receipt_number = $1 where id = $2", [mine.receipt_number, theirs.id]);
    try {
      assert.deepEqual(await find(mine.receipt_number), [mine.id]);
      assert.deepEqual(await find(mine.receipt_number, ownerB), [theirs.id]);
    } finally {
      await sql("update payments set receipt_number = $1 where id = $2", [theirs.receipt_number, theirs.id]);
    }
  });

  // Filters and sorts that go through a relationship into another collection.
  const PATHS: [Slug, string][] = [
    ["members", "trainer.email"],
    ["members", "gym.name"],
    ["leads", "owner.name"],
    ["payments", "member.name"],
    ["payments", "membership.member.name"],
    ["payments", "receivedBy.email"],
    ["memberships", "member.name"],
    ["attendance", "member.name"],
    ["attendance", "by.email"],
    ["contacts", "member.name"],
    ["pauses", "member.name"],
    ["measurements", "member.name"],
    ["tasks", "member.name"],
    ["tasks", "assignee.email"],
    ["users", "gym.name"],
    // Read through another record: see reachThrough in src/collections/fields.ts.
    ["payments", "trainer.email"],
    ["memberships", "trainer.email"],
    ["attendance", "trainer.email"],
  ];
  for (const [slug, path] of PATHS) {
    it(`${slug}: filtering and sorting through ${path}`, async () => {
      const find = (word: string) => fromA("GET", `/api/${slug}${query({ [`where[${path}][contains]`]: word, sort: path, limit: "0" })}`);
      const other = await find("bravo");
      assert.equal(other.status, 200, other.text);
      assert.equal(other.body.totalDocs, 0);
      assert.ok((await find("alpha")).body.totalDocs! > 0, "the same filter finds gym A's own rows");
    });
  }
});

describe("the member's page", () => {
  it("has nothing to show for a member of gym B, whoever asks", async () => {
    for (const role of ROLES) {
      const user = a.gym.users[role];
      assert.equal(await loadMember(await requestAs(user), user, b.adult), null, role);
      assert.equal((await loadMember(await requestAs(user), user, a.adult))?.member.id, a.adult, `${role}, a member of their own gym`);
    }
  });
});

describe("gym A cannot write to gym B through REST", () => {
  for (const slug of SLUGS) {
    const gymField = slug === "gyms" ? "id" : "gym";

    it(`${slug}: update, delete, copy`, async () => {
      const id = await targetInB(slug);
      const theirs = await countRows(slug, b.gym.id);
      const edit = newEdit(slug);
      const filters = [
        query({ "where[id][equals]": id }),
        query({ [`where[${gymField}][equals]`]: b.gym.id }),
        query({ [`where[${gymField}][not_equals]`]: a.gym.id, overrideAccess: "true" }),
      ];

      await leavesBAlone(async () => {
        for (const method of ["PATCH", "DELETE"] as const) {
          const body = method === "PATCH" ? { ...edit.data, gym: a.gym.id } : undefined;
          const one = await fromA(method, `/api/${slug}/${id}`, body);
          assert.equal(one.status, 403, `${method}: ${one.text}`);
          for (const filter of filters) {
            const many = await fromA(method, `/api/${slug}${filter}`, body);
            // Payload answers a bulk request that matches nothing with 200 and an empty list.
            assert.ok(many.status === 403 || (many.status === 200 && many.body.docs?.length === 0), `${method} ${filter}: ${many.text}`);
          }
        }
        const copy = await fromA("POST", `/api/${slug}/${id}/duplicate`, {});
        assert.ok([403, 404].includes(copy.status), `${copy.status} ${copy.text}`);
        // Trying to turn gym A's own record into gym B's.
        await fromA("PATCH", `/api/${slug}/${a.ids[slug]}`, { ...newEdit(slug).data, id });
      });
      assert.ok(await exists(slug, a.ids[slug]), "gym A's own record is still there");
      assert.equal(await edit.savedOn(id), false);

      if (UPDATABLE.includes(slug)) {
        const allowed = await call("PATCH", `/api/${slug}/${id}`, { token: ownerB, body: edit.data });
        assert.equal(allowed.status, 200, allowed.text);
        assert.ok(await edit.savedOn(id), "the same change by gym B's owner is saved");
      }
      // Payload has no copy route for staff, because they sign in. Leads have copying switched off:
      // two open leads may not share a phone number.
      if (slug === "leads") {
        const refused = await call("POST", `/api/${slug}/${id}/duplicate`, { token: ownerB, body: {} });
        assert.notEqual(refused.status, 200, refused.text);
        assert.equal(await countRows(slug, b.gym.id), theirs, "no copy of a lead, even for its own gym");
      } else if (CREATABLE.includes(slug) && slug !== "users") {
        const allowed = await call("POST", `/api/${slug}/${id}/duplicate`, { token: ownerB, body: {} });
        assert.equal(allowed.status, 200, allowed.text);
        assert.equal(await countRows(slug, b.gym.id), theirs + 1, "gym B's owner can copy it");
      }
      if (DELETABLE.includes(slug)) {
        const allowed = await call("DELETE", `/api/${slug}/${id}`, { token: ownerB });
        assert.equal(allowed.status, 200, allowed.text);
        assert.equal(await exists(slug, id), false);
      }
    });

    it(`${slug}: a new record lands in gym A or nowhere`, async () => {
      await leavesBAlone(async () => {
        const mine = await countRows(slug, a.gym.id);
        for (const gym of [b.gym.id, { id: b.gym.id }]) {
          const made = await fromA("POST", `/api/${slug}`, { ...newRecord(slug, a), gym });
          assert.equal(made.status, CREATABLE.includes(slug) ? 201 : 403, made.text);
          if (made.status === 201) {
            const [row] = await sql<{ gym_id: string }>(`select gym_id from ${slug} where id = $1`, [made.body.doc!.id]);
            assert.equal(row.gym_id, a.gym.id);
          }
        }
        assert.equal(await countRows(slug, a.gym.id), mine + (CREATABLE.includes(slug) ? 2 : 0));
        // Reusing the id of a record in gym B must not overwrite it.
        await fromA("POST", `/api/${slug}`, { ...newRecord(slug, a), id: b.ids[slug] });
      });
    });
  }

  it("bulk changes with an open filter touch only gym A", async () => {
    await leavesBAlone(async () => {
      const edit = newEdit("tasks");
      const changed = await fromA("PATCH", `/api/tasks${query({ "where[id][exists]": "true", limit: "0" })}`, edit.data);
      assert.equal(changed.status, 200, changed.text);
      assert.equal(changed.body.docs?.length, await countRows("tasks", a.gym.id));
      const spare = await call("POST", "/api/leads", { token: ownerA, body: newRecord("leads", a) });
      const removed = await fromA("DELETE", `/api/leads${query({ "where[id][not_equals]": a.ids.leads })}`);
      assert.equal(removed.status, 200, removed.text);
      assert.ok(removed.body.docs?.some((doc) => doc.id === spare.body.doc!.id));
      assert.equal(await countRows("leads", a.gym.id), 1);
    });
  });
});

describe("gym A cannot attach gym B's records to its own", () => {
  // Each tries one relationship. `from` is the gym the related record comes from.
  const LINKS: { what: string; slug: Slug; update: boolean; data: (from: Fixture) => Record<string, unknown> }[] = [
    { what: "a lead looked after by", slug: "leads", update: true, data: (from) => ({ owner: from.gym.users.frontdesk.id }) },
    { what: "a member's trainer", slug: "members", update: true, data: (from) => ({ trainer: from.gym.users.trainer.id }) },
    { what: "a task about", slug: "tasks", update: true, data: (from) => ({ member: from.adult }) },
    { what: "a task for", slug: "tasks", update: true, data: (from) => ({ assignee: from.gym.users.trainer.id }) },
    { what: "a measurement of", slug: "measurements", update: true, data: (from) => ({ member: from.adult }) },
    { what: "a new lead looked after by", slug: "leads", update: false, data: (from) => ({ owner: from.gym.users.frontdesk.id }) },
    { what: "a new task about", slug: "tasks", update: false, data: (from) => ({ member: from.adult }) },
    { what: "a new task for", slug: "tasks", update: false, data: (from) => ({ assignee: from.gym.users.trainer.id }) },
    { what: "a new measurement of", slug: "measurements", update: false, data: (from) => ({ member: from.adult }) },
  ];

  for (const { what, slug, update, data } of LINKS) {
    it(`${what} someone in gym B`, async () => {
      const send = (from: Fixture, extra: Record<string, unknown> = {}) =>
        update
          ? fromA("PATCH", `/api/${slug}/${a.ids[slug]}`, { ...data(from), ...extra })
          : fromA("POST", `/api/${slug}`, { ...newRecord(slug, a), ...data(from), ...extra });
      const type = TYPE[slug];
      const mutation = update
        ? `mutation ($id: String!, $data: mutation${type}UpdateInput!) { done: update${type}(id: $id, data: $data) { id } }`
        : `mutation ($data: mutation${type}Input!) { done: create${type}(data: $data) { id } }`;
      const sendGraphql = (from: Fixture, extra: Record<string, unknown> = {}) =>
        update
          ? gqlFromA(mutation, { id: a.ids[slug], data: { ...data(from), ...extra } })
          : gqlFromA(mutation, { data: { ...newRecord(slug, a), ...data(from), ...extra } });

      const was = await snapshot(a.gym.id);
      await leavesBAlone(async () => {
        // The second try also claims the record belongs to gym B, to fool the same-gym check.
        for (const extra of [{}, { gym: b.gym.id }]) {
          const refused = await send(b, extra);
          assert.equal(refused.status, 400, refused.text);
          const gql = await sendGraphql(b, extra);
          assert.equal(gql.body.data?.done, null, gql.text);
          assert.equal(gql.body.errors?.[0]?.extensions?.statusCode, 400, gql.text);
          if (!update) continue;
          const many = await fromA("PATCH", `/api/${slug}${query({ "where[id][equals]": a.ids[slug] })}`, { ...data(b), ...extra });
          assert.equal(many.status, NO_BULK_EDIT.includes(slug) ? 403 : 400, many.text);
          assert.equal(many.body.docs?.length ?? 0, 0, many.text);
        }
      });
      assert.deepEqual(await snapshot(a.gym.id), was, "nothing was saved in gym A either");
      const allowed = await send(a);
      assert.equal(allowed.status, update ? 200 : 201, allowed.text);
      const allowedGraphql = await sendGraphql(a);
      assert.ok(allowedGraphql.body.data?.done, allowedGraphql.text);
    });
  }

  it("says the same about gym B's members as about a member who does not exist", async () => {
    const token = await tokenOf(a.gym.users.trainer);
    const answers: string[] = [];
    for (const member of [randomUUID(), b.adult, b.minor]) {
      const reply = await call("POST", "/api/measurements", { token, body: { ...newRecord("measurements", a), member } });
      assert.ok(reply.status >= 400, reply.text);
      answers.push(`${reply.status} ${reply.text.replaceAll(member, "<id>")}`);
    }
    const [unknown, adult, minor] = answers;
    assert.deepEqual({ adult, minor }, { adult: unknown, minor: unknown }, "the reply tells something about a member of another gym");
  });

  // Nothing in the app can make such a link. If one were ever there, by an import or a repair by hand,
  // filling in the related record must still ask whether the reader may see it.
  const COLUMNS: [Slug, string, Slug][] = [
    ["members", "trainer", "users"],
    ["members", "plan", "plans"],
    ["leads", "owner", "users"],
    ["leads", "member", "members"],
    ["payments", "member", "members"],
    ["payments", "membership", "memberships"],
    ["payments", "receivedBy", "users"],
    ["payments", "refundOf", "payments"],
    ["memberships", "member", "members"],
    ["memberships", "plan", "plans"],
    ["memberships", "soldBy", "users"],
    ["attendance", "member", "members"],
    ["attendance", "by", "users"],
    ["contacts", "member", "members"],
    ["contacts", "lead", "leads"],
    ["contacts", "by", "users"],
    ["pauses", "member", "members"],
    ["measurements", "member", "members"],
    ["tasks", "member", "members"],
    ["tasks", "assignee", "users"],
  ];
  /** A record to point at: not a member who has already checked in today, and for a refund another payment of the same member. */
  async function another(f: Fixture, target: Slug): Promise<string> {
    if (target === "members") return f.minor;
    if (target !== "payments") return f.ids[target];
    const desk = await contextAs(f.gym.users.frontdesk);
    return (await actions.takePayment(desk, { memberId: f.adult, amount: 50, method: "cash", other: true, note: "Towel" })).paymentId;
  }
  for (const [slug, field, target] of COLUMNS) {
    it(`a wrong link already in ${slug}.${field} shows nothing of gym B's ${target} but the id`, async () => {
      const id = a.ids[slug];
      const column = `${field.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)}_id`;
      const [was] = await sql<{ value: string | null }>(`select ${column} as value from ${slug} where id = $1`, [id]);
      const linkTo = (value: string | null) => sql(`update ${slug} set ${column} = $1 where id = $2`, [value, id]);
      const shown = async () => {
        const rest = await call("GET", `/api/${slug}/${id}?depth=5`, { token: ownerA });
        const picked = await call("GET", `/api/${slug}/${id}${query({ depth: "2", [`populate[${target}][id]`]: "true", [`populate[${target}][name]`]: "true" })}`, { token: ownerA });
        const gql = await graphql(`{ ${TYPE[slug]}(id: "${id}") { id ${field} { id createdAt } } }`, ownerA);
        return { rest, picked, gql };
      };
      const [inA, inB] = [await another(a, target), await another(b, target)];
      await linkTo(inB);
      try {
        const { rest, picked, gql } = await shown();
        assert.equal(rest.status, 200, rest.text);
        for (const reply of [rest, picked, gql]) assertNoLeak(await secretsOf(b), reply.text, inB);
      } finally {
        await linkTo(was.value);
      }
      await linkTo(inA);
      try {
        const { rest } = await shown();
        assert.equal((rest.body[field] as { id?: string }).id, inA, "a link inside the gym is filled in");
      } finally {
        await linkTo(was.value);
      }
    });
  }
});

describe("gym A cannot reach gym B through GraphQL", () => {
  const person = "{ id name email }";
  const FIELDS: Record<Slug, string> = {
    members: `id name phone gym { id name } trainer ${person} plan { id name }`,
    leads: `id name phone gym { id name } owner ${person} member { id name }`,
    payments: `id receiptNumber gym { id name } member { id name trainer ${person} } membership { id member { id name } } receivedBy ${person}`,
    memberships: `id gym { id name } member { id name phone } plan { id name } soldBy ${person}`,
    plans: "id name gym { id name }",
    attendance: `id day gym { id name } member { id name phone } by ${person}`,
    contacts: `id day gym { id name } member { id name phone } by ${person}`,
    pauses: "id from gym { id name } member { id name phone }",
    measurements: "id weightKg gym { id name } member { id name phone }",
    tasks: `id text gym { id name } member { id name phone } assignee ${person}`,
    users: "id name email gym { id name }",
    gyms: "id name receiptPrefix nextReceipt",
  };
  const code = (reply: Reply) => reply.body.errors?.[0]?.extensions?.statusCode;

  for (const slug of SLUGS) {
    const type = TYPE[slug];
    const gymField = slug === "gyms" ? "id" : "gym";

    it(`${slug}: queries`, async () => {
      const list = `{ ${type}s(limit: 0) { totalDocs docs { ${FIELDS[slug]} } } }`;
      const own = (await gqlFromA(list)).body.data?.[`${type}s`] as { totalDocs: number; docs: unknown[] };
      assert.equal(own.totalDocs, await countRows(slug, a.gym.id));
      assert.equal(own.docs.length, own.totalDocs);

      const where = `where: { ${gymField}: { equals: "${b.gym.id}" } }`;
      const filtered = `{ ${type}s(limit: 0, ${where}) { totalDocs docs { ${FIELDS[slug]} } } count${type}s(${where}) { totalDocs } }`;
      const totals = (reply: Reply) =>
        [`${type}s`, `count${type}s`].map((key) => (reply.body.data?.[key] as { totalDocs: number } | undefined)?.totalDocs);
      assert.deepEqual(totals(await gqlFromA(filtered)), [0, 0]);
      const theirs = await countRows(slug, b.gym.id);
      assert.deepEqual(totals(await graphql(filtered, ownerB)), [theirs, theirs]);

      const one = `query ($id: String!) { ${type}(id: $id) { ${FIELDS[slug]} } }`;
      const refused = await gqlFromA(one, { id: b.ids[slug] });
      assert.equal(refused.body.data?.[type], null, refused.text);
      assert.equal(code(refused), 404);
      const allowed = await graphql(one, ownerB, { id: b.ids[slug] });
      assert.equal((allowed.body.data?.[type] as { id: string } | null)?.id, b.ids[slug], allowed.text);

      const access = `query ($id: String!) { docAccess${type}(id: $id) { read { permission } } }`;
      const mayRead = (reply: Reply) => (reply.body.data?.[`docAccess${type}`] as { read: { permission: boolean } | null }).read?.permission === true;
      assert.equal(mayRead(await gqlFromA(access, { id: b.ids[slug] })), false);
      assert.equal(mayRead(await graphql(access, ownerB, { id: b.ids[slug] })), true);
    });

    it(`${slug}: mutations`, async () => {
      const id = await targetInB(slug);
      const edit = newEdit(slug);
      const update = `mutation ($id: String!, $data: mutation${type}UpdateInput!) { update${type}(id: $id, data: $data) { id } }`;
      const remove = `mutation ($id: String!) { delete${type}(id: $id) { id } }`;
      const copy = `mutation ($id: String!, $data: mutation${type}Input!) { duplicate${type}(id: $id, data: $data) { id } }`;
      const create = `mutation ($data: mutation${type}Input!) { create${type}(data: $data) { id } }`;

      await leavesBAlone(async () => {
        const attempts: [string, string, Record<string, unknown>][] = [
          [`update${type}`, update, { id, data: { ...edit.data, ...(slug === "gyms" ? {} : { gym: a.gym.id }) } }],
          [`delete${type}`, remove, { id }],
        ];
        // Payload makes no duplicate mutation for staff, nor for leads, where copying is switched off.
        if (slug !== "users" && slug !== "leads") attempts.push([`duplicate${type}`, copy, { id, data: forGraphql(slug, newRecord(slug, a)) }]);
        for (const [name, text, variables] of attempts) {
          const refused = await gqlFromA(text, variables);
          assert.equal(refused.body.data?.[name], null, refused.text);
          assert.ok([403, 404].includes(code(refused)!), refused.text);
        }

        const made = await gqlFromA(create, { data: { ...forGraphql(slug, newRecord(slug, a)), ...(slug === "gyms" ? {} : { gym: b.gym.id }) } });
        const doc = made.body.data?.[`create${type}`] as { id: string } | null | undefined;
        if (CREATABLE.includes(slug)) {
          assert.ok(doc, made.text);
          const [row] = await sql<{ gym_id: string }>(`select gym_id from ${slug} where id = $1`, [doc.id]);
          assert.equal(row.gym_id, a.gym.id);
        } else {
          assert.equal(doc, null, made.text);
          assert.equal(code(made), 403, made.text);
        }
      });

      if (UPDATABLE.includes(slug)) {
        const allowed = await graphql(update, ownerB, { id, data: edit.data });
        assert.ok(await edit.savedOn(id), allowed.text);
      }
      if (DELETABLE.includes(slug)) {
        const allowed = await graphql(remove, ownerB, { id });
        assert.equal(await exists(slug, id), false, allowed.text);
      }
    });
  }
});

/** One fresh person in each state the gym routes act on. */
interface People {
  f: Fixture;
  member: string;
  paused: string;
  payment: string;
  lead: string;
  task: string;
}

async function freshPeople(f: Fixture): Promise<People> {
  const desk = await contextAs(f.gym.users.frontdesk);
  const member = await joinOne(f, "fresh");
  const paused = await joinOne(f, "paused");
  await actions.pause(desk, { memberId: paused, days: 10 });
  const [payment] = await sql<{ id: string }>("select id from payments where member_id = $1", [member]);
  const token = await tokenOf(f.gym.users.owner);
  const lead = await call("POST", "/api/leads", { token, body: newRecord("leads", f) });
  const task = await call("POST", "/api/tasks", { token, body: { ...newRecord("tasks", f), member } });
  return { f, member, paused, payment: payment.id, lead: lead.body.doc!.id, task: task.body.doc!.id };
}

// Every POST /api/gym/... route, once for each id it takes.
// `own` is the caller's gym. `other` is where the id under test comes from.
const ROUTES: { path: string; what: string; body: (own: People, other: People) => Record<string, unknown> }[] = [
  { path: "join", what: "plan", body: (own, other) => ({ ...joinBody(own.f.gym, "joiner"), planId: other.f.gym.plans.month }) },
  { path: "join", what: "trainer", body: (own, other) => ({ ...joinBody(own.f.gym, "joiner"), trainerId: other.f.gym.users.trainer.id }) },
  { path: "join", what: "lead", body: (own, other) => ({ ...joinBody(own.f.gym, "joiner"), leadId: other.lead }) },
  { path: "renew", what: "member", body: (own, other) => ({ memberId: other.member, planId: own.f.gym.plans.month, paid: 0 }) },
  { path: "renew", what: "plan", body: (own, other) => ({ memberId: own.member, planId: other.f.gym.plans.month, paid: 100, method: "upi" }) },
  { path: "payment", what: "member", body: (_, other) => ({ memberId: other.member, amount: 100, method: "cash" }) },
  { path: "refund", what: "payment", body: (_, other) => ({ paymentId: other.payment, endPlan: true }) },
  { path: "pause", what: "member", body: (_, other) => ({ memberId: other.member, days: 7 }) },
  { path: "resume", what: "member", body: (_, other) => ({ memberId: other.paused }) },
  { path: "check-in", what: "member", body: (_, other) => ({ memberId: other.member }) },
  { path: "contact", what: "member", body: (_, other) => ({ memberId: other.member, kind: "dues", channel: "message" }) },
  { path: "contact", what: "lead", body: (_, other) => ({ leadId: other.lead, kind: "enquiry", channel: "call" }) },
  { path: "outcome", what: "member", body: (_, other) => ({ memberId: other.member, reply: "call-me" }) },
];

/** The downloads, which take their filters from the address. tests/exports.test.ts checks what is in them. */
const EXPORTS = ["export/payments.csv", "export/leads.csv"];

describe("gym A cannot reach gym B through the gym routes", () => {
  for (const path of EXPORTS) {
    it(`${path}: with gym B, its plan and its trainer in the address`, async () => {
      const own = await fromA("GET", `/api/gym/${path}`);
      assert.equal(own.status, 200, own.text);
      assert.match(own.text, /alpha/, "gym A's own people are in the file");
      const claims = { gym: b.gym.id, gymId: b.gym.id, gym_id: b.gym.id, overrideAccess: "true" };
      assert.equal((await fromA("GET", `/api/gym/${path}${query(claims)}`)).text, own.text);
      const filtered = await fromA("GET", `/api/gym/${path}${query({ plan: b.gym.plans.month, trainer: b.gym.users.trainer.id })}`);
      assert.equal(filtered.status, 200, filtered.text);
      assert.match((await call("GET", `/api/gym/${path}`, { token: ownerB })).text, /bravo/);
    });
  }

  for (const { path, what, body } of ROUTES) {
    it(`${path}: with a ${what} of gym B, or with gym B in the body`, async () => {
      const own = await freshPeople(a);
      const other = await freshPeople(b);
      const was = await snapshot(a.gym.id);
      await leavesBAlone(async () => {
        const refused = await fromA("POST", `/api/gym/${path}`, body(own, other));
        assert.ok([400, 403, 404].includes(refused.status), `${refused.status} ${refused.text}`);
        assert.deepEqual(await snapshot(a.gym.id), was, "the refused request left nothing behind in gym A");

        const claims = { gym: b.gym.id, gymId: b.gym.id, gym_id: b.gym.id, user: b.gym.users.owner.id };
        const allowed = await fromA("POST", `/api/gym/${path}`, { ...body(own, own), ...claims });
        assert.equal(allowed.status, 200, allowed.text);
        assert.notDeepEqual(await snapshot(a.gym.id), was, "the same request with gym A's own ids is carried out in gym A");
      });
    });
  }

  it("contact: a task of gym B is not ticked off", async () => {
    const own = await freshPeople(a);
    const other = await freshPeople(b);
    const body = (task: string) => ({ memberId: own.member, kind: "task", channel: "call", taskId: task });
    const done = async (id: string) => (await sql<{ done: boolean }>("select done from tasks where id = $1", [id]))[0].done;
    await leavesBAlone(async () => {
      await fromA("POST", "/api/gym/contact", body(other.task));
    });
    assert.equal(await done(other.task), false);
    assert.equal((await fromA("POST", "/api/gym/contact", body(own.task))).status, 200);
    assert.equal(await done(own.task), true);
  });
});

describe("Payload's own routes keep the gyms apart", () => {
  it("me and access describe only the person asking", async () => {
    const me = await fromA("GET", "/api/users/me?depth=5");
    assert.equal((me.body.user as { id: string }).id, a.gym.users.owner.id);
    assert.equal((await fromA("GET", "/api/access")).status, 200);
    const gql = await gqlFromA("{ meUser { user { id name gym { id name } } } Access { canAccessAdmin } }");
    assert.equal((gql.body.data?.meUser as { user: { id: string } }).user.id, a.gym.users.owner.id);
  });

  it("saved screen preferences belong to one person", async () => {
    const mine = { value: { note: "bravo's private list" } };
    const key = "/api/payload-preferences/members-list";
    assert.equal((await call("POST", key, { token: ownerB, body: mine })).status, 200);
    const stored = () => sql("select p.*, r.users_id from payload_preferences p join payload_preferences_rels r on r.parent_id = p.id where r.users_id = $1", [b.gym.users.owner.id]);
    const was = await stored();
    assert.equal(was.length, 1);

    const claim = { user: { relationTo: "users", value: b.gym.users.owner.id } };
    await fromA("GET", key);
    await fromA("GET", `/api/payload-preferences${query({ limit: "0", "where[user.value][equals]": b.gym.users.owner.id })}`);
    await fromA("POST", key, { value: { note: "changed" }, ...claim });
    await fromA("POST", "/api/payload-preferences", { key: "members-list", value: {}, ...claim });
    await fromA("PATCH", `/api/payload-preferences${query({ "where[key][equals]": "members-list" })}`, { value: {} });
    await fromA("PATCH", `/api/payload-preferences/${was[0].id}`, { value: {} });
    await fromA("DELETE", key);
    await fromA("DELETE", `/api/payload-preferences${query({ "where[key][exists]": "true" })}`);
    const gql = await gqlFromA("{ PayloadPreferences(limit: 0) { docs { id key value } } }");
    assert.ok(gql.body.data?.PayloadPreferences, gql.text);

    assert.deepEqual(await stored(), was);
    assert.deepEqual((await call("GET", key, { token: ownerB })).body.value, mine.value);
  });

  it("Payload's internal tables are closed", async () => {
    for (const slug of ["payload-kv", "payload-migrations"]) {
      const reply = await fromA("GET", `/api/${slug}`);
      assert.ok(reply.status >= 400, `${slug}: ${reply.text}`);
      assert.equal(reply.body.docs, undefined);
    }
    const gql = await gqlFromA("{ PayloadKvs { docs { id } } }");
    assert.equal(gql.body.data?.PayloadKvs, null);
  });

  it("forgot password answers the same for a known and an unknown email", async () => {
    const ask = (email: string) => call("POST", "/api/users/forgot-password", { body: { email } });
    const known = await ask(b.gym.users.manager.email);
    const unknown = await ask("nobody@nowhere.test");
    assert.equal(known.status, unknown.status);
    assert.equal(known.text, unknown.text);
    const [row] = await sql<{ token: string }>("select reset_password_token as token from users where id = $1", [b.gym.users.manager.id]);
    assert.ok(row.token, "the known email did get a reset");
    assert.ok(!known.text.includes(row.token), "and the token is not in the reply");
  });

  it("a wrong password gets the same answer for a known and an unknown email", async () => {
    const tryIt = (email: string) => call("POST", "/api/users/login", { body: { email, password: "not the password" } });
    const known = await tryIt(b.gym.users.manager.email);
    const unknown = await tryIt("nobody@nowhere.test");
    assert.deepEqual([known.status, known.text], [unknown.status, unknown.text]);
    assert.equal(known.status, 401);
    const gql = (email: string) => graphql(`mutation { loginUser(email: "${email}", password: "not the password") { token } }`);
    assert.equal((await gql(b.gym.users.manager.email)).text, (await gql("nobody@nowhere.test")).text);
    await sql("update users set login_attempts = 0 where id = $1", [b.gym.users.manager.id]);
  });

  it("an owner cannot unlock a locked account in another gym", async () => {
    const { id, email } = b.gym.users.trainer;
    const attempts = async () => (await sql<{ n: number }>("select login_attempts::int as n from users where id = $1", [id]))[0].n;
    await sql("update users set login_attempts = 10, lock_until = now() + interval '1 hour' where id = $1", [id]);
    try {
      const unlock = (token: string, who: string) => call("POST", "/api/users/unlock", { token, body: { email: who } });
      const gql = await graphql("mutation ($email: String!) { unlockUser(email: $email) }", ownerA, { email });
      const overGraphql = await attempts();
      await sql("update users set login_attempts = 10 where id = $1", [id]);
      const refused = await unlock(ownerA, email);
      const overRest = await attempts();
      const unknown = await unlock(ownerA, "nobody@nowhere.test");
      await sql("update users set login_attempts = 10 where id = $1", [id]);
      assert.equal((await unlock(ownerB, email)).status, 200);
      assert.equal(await attempts(), 0, "gym B's own owner can unlock it");

      assert.deepEqual({ overRest, overGraphql }, { overRest: 10, overGraphql: 10 }, `gym A's owner unlocked it: ${refused.text} ${gql.text}`);
      assert.equal(refused.status, unknown.status, "the reply tells whether an email belongs to another gym's staff");
    } finally {
      await sql("update users set login_attempts = 0, lock_until = null where id = $1", [id]);
    }
  });
});

describe("signed-out callers get nothing", () => {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  let callers: Record<string, string | undefined>;
  let secrets: string[];

  /** Each of these callers is turned away from this request, and is told nothing. */
  async function turnedAway(method: Method, path: string, body?: unknown): Promise<void> {
    for (const [who, token] of Object.entries(callers)) {
      const reply = await call(method, path, { token, body });
      assert.ok([401, 403].includes(reply.status), `${who}: ${method} ${path} answered ${reply.status} ${reply.text}`);
      assertNoLeak(secrets, reply.text, `${path} ${JSON.stringify(body)}`);
    }
  }

  async function changesNothing(attack: () => Promise<void>): Promise<void> {
    const was = [await snapshot(a.gym.id), await snapshot(b.gym.id)];
    await attack();
    assert.deepEqual([await snapshot(a.gym.id), await snapshot(b.gym.id)], was);
  }

  before(async () => {
    /** The token of a second owner, which works until `leave` is done to their account. */
    async function tokenAfter(name: string, leave: (id: string) => Promise<unknown>): Promise<string> {
      const staff = { ...newRecord("users", a), email: `${name}@alpha.test`, role: "owner" };
      const made = await call("POST", "/api/users", { token: ownerA, body: staff });
      const token = await login(staff.email, PASSWORD);
      assert.ok((await call("GET", "/api/members", { token })).body.totalDocs! > 0, "the token works until then");
      await leave(made.body.doc!.id);
      return token;
    }
    const switchedOff = await tokenAfter("leaver", (id) => call("PATCH", `/api/users/${id}`, { token: ownerA, body: { active: false } }));
    // The app refuses this, but somebody with access to the database could do it.
    const deleted = await tokenAfter("deleted", (id) => sql("delete from users where id = $1", [id]));

    const owner = a.gym.users.owner;
    const claims = { id: owner.id, collection: "users", email: owner.email, iat: 1_800_000_000, exp: 4_000_000_000 };
    const unsigned = `${part({ alg: "HS256", typ: "JWT" })}.${part(claims)}`;
    callers = {
      "no token": undefined,
      "a garbage token": "not.a.token",
      "a token signed with another secret": `${unsigned}.${createHmac("sha256", "another secret").update(unsigned).digest("base64url")}`,
      "a token with no signature": `${part({ alg: "none", typ: "JWT" })}.${part(claims)}.`,
      "the token of somebody who was switched off": switchedOff,
      "the token of a deleted user": deleted,
    };
    secrets = [...(await secretsOf(a)), ...(await secretsOf(b))];
  });

  for (const slug of SLUGS) {
    it(`${slug}: every REST route`, async () => {
      const id = a.ids[slug];
      const edit = newEdit(slug).data;
      const all = query({ "where[id][exists]": "true", limit: "0" });
      await changesNothing(async () => {
        await turnedAway("GET", `/api/${slug}?limit=0&depth=4`);
        await turnedAway("GET", `/api/${slug}/count`);
        await turnedAway("GET", `/api/${slug}/${id}?overrideAccess=true`);
        await turnedAway("POST", `/api/${slug}`, { ...newRecord(slug, a), gym: a.gym.id });
        await turnedAway("PATCH", `/api/${slug}/${id}`, edit);
        await turnedAway("PATCH", `/api/${slug}${all}`, edit);
        await turnedAway("DELETE", `/api/${slug}/${id}`);
        await turnedAway("DELETE", `/api/${slug}${all}`);
      });
      const allowed = await call("GET", `/api/${slug}?limit=0`, { token: ownerA });
      assert.equal(allowed.body.totalDocs, await countRows(slug, a.gym.id));
    });

    it(`${slug}: GraphQL`, async () => {
      const type = TYPE[slug];
      const id = a.ids[slug];
      const read = `{ ${type}s { totalDocs docs { id } } ${type}(id: "${id}") { id } count${type}s { totalDocs } }`;
      const update = `mutation ($data: mutation${type}UpdateInput!) { update${type}(id: "${id}", data: $data) { id } }`;
      const create = `mutation ($data: mutation${type}Input!) { create${type}(data: $data) { id } }`;
      const data = newEdit(slug).data;
      await changesNothing(async () => {
        for (const [who, token] of Object.entries(callers)) {
          const queries: [string, Record<string, unknown> | undefined][] = [
            [read, undefined],
            [create, { data: forGraphql(slug, newRecord(slug, a)) }],
            [update, { data }],
            [`mutation { delete${type}(id: "${id}") { id } }`, undefined],
          ];
          for (const [text, variables] of queries) {
            const reply = await graphql(text, token, variables);
            const values = Object.values(reply.body.data ?? {});
            assert.ok(values.length > 0 && values.every((value) => value === null), `${who}: ${reply.text}`);
            assert.equal(reply.body.errors?.length, values.length);
            assert.ok(reply.body.errors.every((e) => e.extensions?.statusCode === 403), `${who}: ${reply.text}`);
            assertNoLeak(secrets, reply.text, text);
          }
        }
      });
      const allowed = (await graphql(read, ownerA)).body.data as Record<string, { id?: string; totalDocs?: number }>;
      assert.equal(allowed[type].id, id);
      assert.ok(allowed[`${type}s`].totalDocs! > 0);
    });
  }

  it("every gym route", async () => {
    for (const { path, body } of ROUTES) {
      const own = await freshPeople(a);
      const sent = body(own, own);
      secrets = await secretsOf(a);
      await changesNothing(() => turnedAway("POST", `/api/gym/${path}`, sent));
      const allowed = await call("POST", `/api/gym/${path}`, { token: ownerA, body: sent });
      assert.equal(allowed.status, 200, `${path}: ${allowed.text}`);
    }
    for (const path of EXPORTS) await changesNothing(() => turnedAway("GET", `/api/gym/${path}`));
  });

  it("the account routes say nothing about anyone", async () => {
    for (const [who, token] of Object.entries(callers)) {
      const me = await call("GET", "/api/users/me", { token });
      assert.equal(me.body.user, null, who);
      for (const path of ["/api/users/me", "/api/access", "/api/users/init"]) {
        assertNoLeak(secrets, (await call("GET", path, { token })).text, path);
      }
      const access = (await call("GET", "/api/access", { token })).body;
      assert.ok(!access.canAccessAdmin && !access.collections, JSON.stringify(access));
      const gql = await graphql("{ meUser { user { id } } }", token);
      assert.equal((gql.body.data?.meUser as { user: unknown } | null)?.user ?? null, null);
    }
    assert.ok((await call("GET", "/api/access", { token: ownerA })).body.collections, "a signed-in owner is told their rights");
  });

  it("nobody can sign themselves up, unlock an account or read preferences", async () => {
    await changesNothing(async () => {
      await turnedAway("POST", "/api/users/first-register", { ...newRecord("users", a), role: "owner", gym: a.gym.id });
      await turnedAway("POST", "/api/users/unlock", { email: a.gym.users.owner.email });
      await turnedAway("POST", "/api/users/refresh-token");
      await turnedAway("GET", "/api/payload-preferences");
      const reset = await call("POST", "/api/users/reset-password", { body: { token: "guess", password: PASSWORD } });
      assert.equal(reset.status, 403, reset.text);
      const wrong = await call("POST", "/api/users/login", { body: { email: "nobody@nowhere.test", password: newPhone() } });
      assert.equal(wrong.status, 401, wrong.text);
    });
  });
});
