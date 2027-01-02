// The rules a lead keeps however it is changed: one open lead per phone number, no lead for
// somebody who is already a member, and no lost reason on a lead that is no longer lost.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { indiaDay } from "../src/lib/india.ts";
import { joinBody, joinOne, newPhone } from "./fixtures.ts";
import { atOnce, call, createGym, graphql, resetDatabase, shutdown, sql, type Reply, type TestGym, tokenOf } from "./helpers.ts";

let alpha: TestGym;
let bravo: TestGym;
let desk: string;

before(async () => {
  const payload = await resetDatabase();
  alpha = await createGym(payload, "alpha");
  bravo = await createGym(payload, "bravo");
  desk = await tokenOf(alpha.users.frontdesk);
});

after(shutdown);

const add = (token: string, name: string, phone: string, over: Record<string, unknown> = {}): Promise<Reply> =>
  call("POST", "/api/leads", { token, body: { name, phone, source: "walk-in", ...over } });

async function added(name: string, phone: string): Promise<string> {
  const made = await add(desk, name, phone);
  assert.equal(made.status, 201, made.text);
  return (made.body.doc as { id: string }).id;
}

describe("a phone number", () => {
  it("is refused for a new lead while another open lead has it, and the reply names that lead", async () => {
    const phone = newPhone();
    await added("First Asker", phone);
    const again = await add(desk, "Second Asker", `+91 ${phone.slice(0, 5)} ${phone.slice(5)}`);
    assert.equal(again.status, 400, again.text);
    assert.match(again.text, /First Asker already has this number/);
    const [{ count }] = await sql<{ count: number }>("select count(*)::int as count from leads where phone = $1", [phone]);
    assert.equal(count, 1);
  });

  it("is refused for a new lead when a member has it", async () => {
    const phone = newPhone();
    await joinOne({ slug: "alpha", gym: alpha }, "Member Already", { phone });
    const refused = await add(desk, "Same Person", phone);
    assert.equal(refused.status, 400, refused.text);
    assert.match(refused.text, /Member Already already has this number/);
  });

  it("cannot be changed to one that is taken, and can be saved again unchanged", async () => {
    const taken = newPhone();
    await added("Holder", taken);
    const id = await added("Mover", newPhone());
    const refused = await call("PATCH", `/api/leads/${id}`, { token: desk, body: { phone: taken } });
    assert.equal(refused.status, 400, refused.text);
    const renamed = await call("PATCH", `/api/leads/${id}`, { token: desk, body: { name: "Mover Renamed" } });
    assert.equal(renamed.status, 200, renamed.text);
  });

  it("is free again once the lead that had it is lost", async () => {
    const phone = newPhone();
    const id = await added("Gave Up", phone);
    const lost = await call("PATCH", `/api/leads/${id}`, { token: desk, body: { stage: "lost", lostReason: "price" } });
    assert.equal(lost.status, 200, lost.text);
    assert.equal((await add(desk, "Asked Again", phone)).status, 201);
  });

  it("is judged inside one gym: the other gym may have the same number, and learns nothing", async () => {
    const phone = newPhone();
    await added("Alpha Only", phone);
    const other = await add(await tokenOf(bravo.users.frontdesk), "Bravo Asker", phone);
    assert.equal(other.status, 201, other.text);
    assert.doesNotMatch(other.text, /Alpha Only/);
  });
});

describe("one open lead per number, and none for a member, however it would come about", () => {
  const change = (id: string, data: Record<string, unknown>) => call("PATCH", `/api/leads/${id}`, { token: desk, body: data });
  const join = (body: Record<string, unknown>) => call("POST", "/api/gym/join", { token: desk, body: { ...joinBody(alpha, "Joiner"), ...body } });
  const stored = async (id: string) =>
    (await sql<{ stage: string; member_id: string | null; closed_on: string | null }>("select stage::text as stage, member_id, closed_on from leads where id = $1", [id]))[0];
  async function lost(name: string, phone: string): Promise<string> {
    const id = await added(name, phone);
    assert.equal((await change(id, { stage: "lost", lostReason: "price" })).status, 200);
    return id;
  }

  it("a lost lead cannot come back while another open lead has the number", async () => {
    const phone = newPhone();
    const id = await lost("Lost First", phone);
    const second = await added("Asked Second", phone);
    for (const stage of ["new", "contacted", "trial"]) {
      const refused = await change(id, { stage, trialOn: indiaDay() });
      assert.equal(refused.status, 400, refused.text);
      assert.match(refused.text, /Asked Second already has this number/);
    }
    assert.equal((await stored(id)).stage, "lost");
    // The other way round it may: the second one is lost first.
    assert.equal((await change(second, { stage: "lost", lostReason: "price" })).status, 200);
    assert.equal((await change(id, { stage: "contacted" })).status, 200);
  });

  // Payload saves the records of a bulk edit side by side, so each of two lost leads with one number looks alone.
  it("several leads cannot be changed in one go, whoever asks", async () => {
    const phone = newPhone();
    const ids = [await lost("Lost Once", phone), await lost("Lost Twice", phone)];
    for (const user of Object.values(alpha.users)) {
      const many = await call("PATCH", `/api/leads?where[id][in]=${ids.join()}`, { token: await tokenOf(user), body: { stage: "contacted" } });
      assert.equal(many.status, 403, many.text);
    }
    for (const id of ids) assert.equal((await stored(id)).stage, "lost");
  });

  it("nor once the person is a member", async () => {
    const phone = newPhone();
    const id = await lost("Lost Then Joined", phone);
    await joinOne({ slug: "alpha", gym: alpha }, "Joined Anyway", { phone, name: "Joined Anyway" });
    const refused = await change(id, { stage: "contacted" });
    assert.equal(refused.status, 400, refused.text);
    assert.match(refused.text, /Joined Anyway already has this number/);
  });

  it("joining with New member closes the open lead with that number", async () => {
    const phone = newPhone();
    const id = await added("Walked In", phone);
    const elsewhere = await add(await tokenOf(bravo.users.frontdesk), "Other Gym", phone);
    const joined = await join({ phone: `+91 ${phone}` });
    assert.equal(joined.status, 200, joined.text);
    assert.deepEqual(await stored(id), { stage: "joined", member_id: joined.body.memberId, closed_on: indiaDay() });
    assert.equal((await stored(elsewhere.body.doc!.id)).stage, "new", "the other gym's lead is not touched");
  });

  it("and leaves it open when the joining fails", async () => {
    const phone = newPhone();
    const id = await added("Not Yet", phone);
    assert.equal((await join({ phone, trainerId: bravo.users.trainer.id })).status, 400);
    assert.deepEqual(await stored(id), { stage: "new", member_id: null, closed_on: null });
  });

  it("a lead cannot join with the number of a second open lead", async () => {
    const phone = newPhone();
    const leadId = await added("Joining Lead", newPhone());
    const second = await added("Number Owner", phone);
    const refused = await join({ leadId, phone });
    assert.equal(refused.status, 409, refused.text);
    assert.match(refused.text, /Number Owner already has this number/);
    assert.deepEqual([(await stored(leadId)).stage, (await stored(second)).stage], ["new", "new"]);
  });

  it("a member's number cannot be changed to an open lead's, or to another member's", async () => {
    const phone = newPhone();
    const memberId = await joinOne({ slug: "alpha", gym: alpha }, "Changer");
    const other = newPhone();
    await joinOne({ slug: "alpha", gym: alpha }, "other", { name: "Other Member", phone: other });
    const id = await added("Open Lead", phone);
    const edit = (data: Record<string, unknown>) => call("PATCH", `/api/members/${memberId}`, { token: desk, body: data });
    for (const [taken, name] of [[phone, "Open Lead"], [other, "Other Member"]]) {
      const refused = await edit({ phone: taken });
      assert.equal(refused.status, 400, refused.text);
      assert.match(refused.text, new RegExp(`${name} already has this number`));
    }
    await change(id, { stage: "lost", lostReason: "price" });
    assert.equal((await edit({ phone })).status, 200);
    assert.equal((await edit({ phone, name: "Changer Again" })).status, 200, "saving it unchanged");
  });

  it("two desks adding one number at the same moment: one lead, and the other is told whose it is", async () => {
    for (const query of [false, true]) {
      const phone = newPhone();
      const text = `mutation { createLead(data: { name: "Second Desk", phone: "${phone}", source: phone, stage: new }) { id } }`;
      const replies = await atOnce("lock table leads in share mode", [], [
        () => add(desk, "First Desk", phone),
        () => (query ? graphql(text, desk) : add(desk, "Second Desk", phone)),
      ]);
      assert.equal(replies[0].status, 201, replies[0].text);
      assert.match(replies[1].text, /First Desk already has this number/);
      assert.equal((await sql("select 1 from leads where phone = $1", [phone])).length, 1);
    }
  });

  it("the database itself refuses a second open lead, should anything get past the rules", async () => {
    const phone = newPhone();
    const id = await added("Open One", phone);
    const copy = (stage: string) =>
      sql("insert into leads (gym_id, name, phone, source, stage) select gym_id, 'Copy', phone, source, $2::enum_leads_stage from leads where id = $1", [id, stage]);
    for (const stage of ["new", "contacted", "trial"]) await assert.rejects(copy(stage), /leads_open_phone_idx/);
    await copy("lost");
  });
});

describe("a name", () => {
  it("of more than 80 characters is refused, since a member could never be made from it", async () => {
    assert.equal((await add(desk, "N".repeat(81), newPhone())).status, 400);
    assert.equal((await add(desk, "N".repeat(80), newPhone())).status, 201);
  });
});

describe("a lead that leaves Lost", () => {
  it("drops its reason and its closing day", async () => {
    const id = await added("Came Round", newPhone());
    const lost = await call("PATCH", `/api/leads/${id}`, { token: desk, body: { stage: "lost", lostReason: "location" } });
    assert.equal(lost.status, 200, lost.text);
    const stored = async () => (await sql<{ stage: string; lost_reason: string | null; closed_on: string | null }>("select stage::text, lost_reason::text, closed_on from leads where id = $1", [id]))[0];
    assert.deepEqual(await stored(), { stage: "lost", lost_reason: "location", closed_on: indiaDay() });

    const back = await call("PATCH", `/api/leads/${id}`, { token: desk, body: { stage: "contacted" } });
    assert.equal(back.status, 200, back.text);
    assert.deepEqual(await stored(), { stage: "contacted", lost_reason: null, closed_on: null });
  });
});
