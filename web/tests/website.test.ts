// The free-session form on the public website: what a visitor can do with it, and what they cannot learn from it.

import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { gym as site } from "../src/config/gym.ts";
import { addDays } from "../src/lib/dates.ts";
import { indiaDay } from "../src/lib/india.ts";
import { MOST_A_DAY } from "../src/server/website.ts";
import { joinOne, newPhone } from "./fixtures.ts";
import { atOnce, call, createGym, resetDatabase, shutdown, sql, type Reply, type TestGym, tokenOf } from "./helpers.ts";

const today = indiaDay();
let ours: TestGym;
let other: TestGym;

interface Lead {
  gym_id: string;
  name: string;
  goal: string;
  source: string;
  stage: string;
  enquired_on: string;
  follow_up_on: string;
  owner_id: string | null;
}

before(async () => {
  const payload = await resetDatabase();
  ours = await createGym(payload, "alpha");
  other = await createGym(payload, "bravo");
});

beforeEach(async () => {
  await sql("update gyms set name = $1 where id = $2", [site.name, ours.id]);
  await sql("update gyms set name = 'Somebody else' where id = $1", [other.id]);
});

after(shutdown);

const ask = (body: unknown, token?: string): Promise<Reply> => call("POST", "/api/website/trial", { body, token });
const visitor = (phone: string, over: Record<string, unknown> = {}) => ({ name: "Web Visitor", phone, goal: "Get stronger", ...over });
const leadsWith = (phone: string) => sql<Lead>("select * from leads where phone = $1", [phone]);

describe("the website's form", () => {
  it("adds a new lead to the website's gym, to be called today", async () => {
    const phone = newPhone();
    const reply = await ask(visitor(`+91 ${phone}`, { name: "  Web Visitor " }));
    assert.equal(reply.status, 200, reply.text);
    const [lead, ...more] = await leadsWith(phone);
    assert.equal(more.length, 0);
    assert.deepEqual(
      [lead.gym_id, lead.name, lead.goal, lead.source, lead.stage, lead.enquired_on, lead.follow_up_on],
      [ours.id, "Web Visitor", "Get stronger", "website", "new", today, today],
    );
  });

  it("takes nothing but a name, a number and a goal", async () => {
    const phone = newPhone();
    const sent = visitor(phone, { gym: other.id, source: "referral", stage: "joined", owner: ours.users.owner.id, followUpOn: "2020-01-01", note: "x" });
    assert.equal((await ask(sent)).status, 200);
    const [lead] = await leadsWith(phone);
    assert.deepEqual([lead.gym_id, lead.source, lead.stage, lead.owner_id, lead.follow_up_on], [ours.id, "website", "new", null, today]);
  });

  it("goes to the website's gym also when the sender is signed in to another one", async () => {
    const phone = newPhone();
    assert.equal((await ask(visitor(phone), await tokenOf(other.users.owner))).status, 200);
    assert.deepEqual((await leadsWith(phone)).map((lead) => lead.gym_id), [ours.id]);
  });

  it("says the same about a number nobody has, a lead's and a member's", async () => {
    const [unknown, lead, member] = [newPhone(), newPhone(), newPhone()];
    await ask(visitor(lead, { name: "First Asker" }));
    await joinOne({ slug: "alpha", gym: ours }, "Secret Member", { phone: member });
    const replies = [await ask(visitor(unknown)), await ask(visitor(lead)), await ask(visitor(member))];
    assert.deepEqual(new Set(replies.map((reply) => `${reply.status} ${reply.text}`)), new Set(['200 {"ok":true}']));
    assert.deepEqual((await leadsWith(lead)).map((row) => row.name), ["First Asker"]);
    assert.equal((await leadsWith(member)).length, 0);
  });

  it("leaves one call-back for a member who asks, with their trainer or else the owner", async () => {
    const callBacks = (member: string) =>
      sql<{ text: string; assignee_id: string; created_on: string; done: boolean }>("select * from tasks where member_id = $1 order by created_at", [member]);
    const phone = newPhone();
    const member = await joinOne({ slug: "alpha", gym: ours }, "Lapsed Member", { phone });
    await sql("update members set plan_ends_on = $1 where id = $2", [addDays(today, -200), member]);
    await ask(visitor(phone));
    await ask(visitor(phone));
    const [task, ...more] = await callBacks(member);
    assert.equal(more.length, 0);
    const [{ trainer_id: trainer }] = await sql<{ trainer_id: string }>("select trainer_id from members where id = $1", [member]);
    assert.deepEqual([task.assignee_id, task.created_on, task.done], [trainer, today, false]);

    await sql("update tasks set done = true where member_id = $1", [member]);
    await sql("update users set active = false where id = $1", [trainer]);
    try {
      await ask(visitor(phone));
      assert.deepEqual((await callBacks(member)).map((row) => row.assignee_id), [trainer, ours.users.owner.id]);
    } finally {
      await sql("update users set active = true where id = $1", [trainer]);
    }
  });

  it("takes names of any script, and nothing that could turn into a link or a message", async () => {
    for (const [sent, kept] of [
      ["S.Kumar", "S. Kumar"],
      ["Anne-Marie D'Souza", "Anne-Marie D'Souza"],
      ["प्रिया शर्मा", "प्रिया शर्मा"],
      ["മീര നായർ", "മീര നായർ"],
      ["Asha\u00a0\n Rao", "Asha Rao"],
      ["pay.example.com", "pay. example. com"],
    ]) {
      const phone = newPhone();
      const reply = await ask(visitor(phone, { name: sent }));
      assert.equal(reply.status, 200, reply.text);
      assert.equal((await leadsWith(phone))[0].name, kept);
    }
    for (const name of ["https://pay.example/x", "Asha\u0000", "Call 98765 43210", "www.x.in/a", "<b>Asha</b>", "*Asha*"]) {
      const phone = newPhone();
      assert.equal((await ask(visitor(phone, { name }))).status, 400, name);
      assert.equal((await leadsWith(phone)).length, 0);
    }
  });

  it("brings a lead who asks again back to today, and leaves a booked trial alone", async () => {
    const [waiting, booked] = [newPhone(), newPhone()];
    await ask(visitor(waiting));
    await ask(visitor(booked));
    const later = addDays(today, 5);
    await sql("update leads set stage = 'contacted', follow_up_on = $1 where phone = $2", [later, waiting]);
    await sql("update leads set stage = 'trial', trial_on = $1, follow_up_on = $1 where phone = $2", [later, booked]);
    await ask(visitor(waiting));
    await ask(visitor(booked));
    assert.equal((await leadsWith(waiting))[0].follow_up_on, today);
    assert.equal((await leadsWith(booked))[0].follow_up_on, later);
  });

  it("adds one lead when the button is pressed twice at once", async () => {
    const phone = newPhone();
    const replies = await atOnce("lock table leads in share mode", [], [1, 2, 3].map(() => () => ask(visitor(phone))));
    assert.deepEqual(replies.map((reply) => reply.status), [200, 200, 200]);
    assert.equal((await leadsWith(phone)).length, 1);
  });

  it("refuses what is not a name, a number or one of the goals", async () => {
    const before = await sql("select id from leads");
    const phone = newPhone();
    for (const body of [
      null,
      "text",
      [],
      {},
      visitor(phone, { name: " " }),
      visitor(phone, { name: "x".repeat(81) }),
      visitor(phone, { name: { $ne: "" } }),
      visitor("12345"),
      visitor("+44 7700 900123"),
      visitor(phone, { goal: "Something else" }),
      visitor(phone, { goal: undefined }),
    ]) {
      const reply = await ask(body);
      assert.equal(reply.status, 400, JSON.stringify(body));
      assert.ok(reply.body.error);
    }
    assert.equal((await sql("select id from leads")).length, before.length);
  });

  it("saves nothing when no gym, or more than one, has the website's name", async () => {
    const phone = newPhone();
    await sql("update gyms set name = 'Renamed' where id = $1", [ours.id]);
    const none = await ask(visitor(phone));
    await sql("update gyms set name = $1", [site.name]);
    const two = await ask(visitor(phone));
    for (const reply of [none, two]) {
      assert.equal(reply.status, 409);
      assert.match(reply.text, new RegExp(site.phone));
    }
    assert.equal((await leadsWith(phone)).length, 0);
  });

  it("stops for the day at a number of requests no gym gets", async () => {
    const [{ count }] = await sql<{ count: number }>(
      "select count(*)::int as count from leads where gym_id = $1 and source = 'website' and enquired_on = $2",
      [ours.id, today],
    );
    await sql(
      `insert into leads (gym_id, name, phone, source, stage, enquired_on, follow_up_on)
       select $1, 'Flood', '56' || lpad(n::text, 8, '0'), 'website', 'new', $2, $2 from generate_series(1, $3::int) n`,
      [ours.id, today, MOST_A_DAY - 1 - count],
    );
    const [last, tooMany] = [newPhone(), newPhone()];
    assert.equal((await ask(visitor(last))).status, 200);
    assert.equal((await ask(visitor(tooMany))).status, 409);
    assert.equal((await leadsWith(tooMany)).length, 0);
  });

  it("still opens nothing else to somebody who is not signed in", async () => {
    assert.equal((await call("POST", "/api/leads", { body: visitor(newPhone()) })).status, 403);
    assert.equal((await call("GET", "/api/leads")).status, 403);
  });
});
