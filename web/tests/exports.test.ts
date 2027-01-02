// The two CSV downloads: who may have them, whose rows are in them, and every character of a known file.
// Everything is dated March 2026, because the real clock decides what "today" is for these routes.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { indiaDay } from "../src/lib/india.ts";
import * as actions from "../src/server/actions.ts";
import { dbOf } from "../src/server/db.ts";
import { parseFilters } from "../src/server/filters.ts";
import { moneyNumbers } from "../src/server/reports.ts";
import { api, call, contextAs, createGym, getTestPayload, PASSWORD, resetDatabase, shutdown, sql, type Role, type TestGym, tokenOf } from "./helpers.ts";

const at = (day: string, time: string) => new Date(`${day}T${time}:00+05:30`);
const MARCH = "from=2026-03-01&to=2026-03-31";
const PAYMENTS = "/api/gym/export/payments.csv";
const LEADS = "/api/gym/export/leads.csv";

let alpha: TestGym;
let bravo: TestGym;
let uday: string;
let owner: string;

/** The file as text, without the three bytes at the start that tell Excel it is UTF-8. */
async function download(path: string, token = owner): Promise<string> {
  const response = await api("GET", path, { token });
  assert.equal(response.status, 200, path);
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(bytes.subarray(0, 3).toString("hex"), "efbbbf", "the file says it is UTF-8");
  return bytes.subarray(3).toString("utf8");
}

/** The first column of every row under the headings. Only for files with no line breaks inside a cell. */
async function firstColumn(path: string, token = owner): Promise<string[]> {
  const lines = (await download(path, token)).trimEnd().split("\r\n").slice(1);
  return lines.map((line) => line.split(",")[0]);
}

before(async () => {
  const payload = await resetDatabase();
  alpha = await createGym(payload, "alpha");
  bravo = await createGym(payload, "bravo");
  owner = await tokenOf(alpha.users.owner);
  const second = await payload.create({
    collection: "users",
    data: { name: "Uday", email: "uday@alpha.test", password: PASSWORD, role: "trainer", gym: alpha.id },
    overrideAccess: true,
  });
  uday = second.id;

  let phone = 5_550_003_000;
  const join = async (gym: TestGym, name: string, day: string, time: string, over: Record<string, unknown> = {}) => {
    phone += 1;
    const body = { name, phone: String(phone), planId: gym.plans.month, trainerId: gym.users.trainer.id, trainingDays: [1], paid: 1500, method: "cash" };
    return (await actions.join(await contextAs(gym.users.frontdesk, at(day, time)), { ...body, ...over })).memberId;
  };
  const sell = async (memberId: string, day: string, time: string, amount: number, note: string) =>
    actions.takePayment(await contextAs(alpha.users.manager, at(day, time)), { memberId, amount, method: "card", other: true, note });

  // In this order the receipts are AL-000001 to AL-000010.
  const asha = await join(alpha, 'Asha "Ash" Rao', "2026-03-01", "00:10");
  await join(alpha, "=1+1", "2026-03-02", "09:00", { paid: 500 });
  await join(alpha, "+Plus, Person", "2026-03-03", "09:00", { planId: alpha.plans.quarter, paid: 4000, method: "upi" });
  await join(alpha, "-Minus", "2026-03-04", "09:00", { trainerId: uday });
  await join(alpha, "@At", "2026-03-05", "09:00", { method: "bank" });
  await sell(asha, "2026-03-06", "18:05", 300, 'Shaker, "large"\nand a towel');
  await sell(asha, "2026-03-07", "18:05", 200, "=2,5");
  const [first] = await sql<{ id: string }>("select id from payments where receipt_number = 'AL-000002'");
  await actions.refund(await contextAs(alpha.users.owner, at("2026-03-31", "23:50")), { paymentId: first.id });
  await join(alpha, "April", "2026-04-01", "00:10");
  await join(alpha, "February", "2026-02-28", "23:50");
  await join(bravo, "Bravo member", "2026-03-10", "09:00", { method: "upi" });

  // Two open leads of a gym may not share a number, so each gets the next one: 5550004001 to 5550004009.
  let leadPhone = 5_550_004_000;
  const lead = async (gym: TestGym, name: string, source: string, enquiredOn: string, over: Record<string, unknown> = {}) => {
    leadPhone += 1;
    const body = { name, phone: String(leadPhone), source, enquiredOn, followUpOn: enquiredOn, ...over };
    const made = await call("POST", "/api/leads", { token: await tokenOf(gym.users.owner), body });
    assert.equal(made.status, 201, made.text);
  };
  await lead(alpha, "February lead", "google", "2026-02-28");
  await lead(alpha, "Nila", "website", "2026-03-01", { goal: "Get stronger", owner: alpha.users.frontdesk.id, stage: "trial", trialOn: "2026-03-04" });
  await lead(alpha, '=cmd|"x", y', "walk-in", "2026-03-02");
  await lead(alpha, "+91 caller", "phone", "2026-03-03");
  await lead(alpha, "-dash", "instagram", "2026-03-04");
  await lead(alpha, "\t@tab", "referral", "2026-03-05");
  await lead(alpha, "Omar", "google", "2026-03-31", { stage: "lost", lostReason: "no-reply" });
  await lead(alpha, "April lead", "google", "2026-04-01");
  await lead(bravo, "Bravo lead", "website", "2026-03-02");
  // The server writes the real today here.
  await sql("update leads set closed_on = '2026-04-02' where name = 'Omar'");

  // Asha has two leads, and Google's closed first. +Plus came by phone. The other gym's lead says nothing about -Minus.
  const became = (lead: string, member: string) =>
    sql("update leads set member_id = (select id from members where name = $2) where name = $1", [lead, member]);
  await became("Nila", 'Asha "Ash" Rao');
  await became("Omar", 'Asha "Ash" Rao');
  await became("+91 caller", "+Plus, Person");
  await became("Bravo lead", "-Minus");
});

after(shutdown);

describe("who may download", () => {
  const POLICY: { path: string; roles: readonly Role[] }[] = [
    { path: PAYMENTS, roles: ["owner", "manager"] },
    { path: LEADS, roles: ["owner", "manager", "frontdesk"] },
  ];
  for (const { path, roles } of POLICY) {
    for (const role of ["owner", "manager", "frontdesk", "trainer"] as const) {
      it(`${role}: ${path}`, async () => {
        const reply = await call("GET", `${path}?${MARCH}`, { token: await tokenOf(alpha.users[role]) });
        if (roles.includes(role)) {
          assert.equal(reply.status, 200);
          assert.match(reply.text, /5550/, "there are people in the file");
        } else {
          assert.equal(reply.status, 403);
          assert.deepEqual(reply.body, { error: "Your role cannot do this." });
        }
      });
    }

    it(`signed out: ${path}`, async () => {
      for (const token of [undefined, "not.a.token"]) {
        const reply = await call("GET", `${path}?${MARCH}`, { token });
        assert.equal(reply.status, 401);
        assert.deepEqual(reply.body, { error: "Sign in first." });
      }
    });
  }
});

describe("the payments file", () => {
  it("is exactly this for March", async () => {
    assert.equal(
      await download(`${PAYMENTS}?${MARCH}`),
      [
        "Receipt number,Paid at (India time),Member,Phone,Plan,Kind,Method,Amount (rupees),Note,Received by",
        'AL-000001,2026-03-01 00:10,"Asha ""Ash"" Rao",5550003001,1 month,New member,Cash,1500,,alpha frontdesk',
        "AL-000002,2026-03-02 09:00,'=1+1,5550003002,1 month,New member,Cash,500,,alpha frontdesk",
        "AL-000003,2026-03-03 09:00,\"'+Plus, Person\",5550003003,3 months,New member,UPI,4000,,alpha frontdesk",
        "AL-000004,2026-03-04 09:00,'-Minus,5550003004,1 month,New member,Cash,1500,,alpha frontdesk",
        "AL-000005,2026-03-05 09:00,'@At,5550003005,1 month,New member,Bank transfer,1500,,alpha frontdesk",
        'AL-000006,2026-03-06 18:05,"Asha ""Ash"" Rao",5550003001,,Other,Card,300,"Shaker, ""large""\nand a towel",alpha manager',
        "AL-000007,2026-03-07 18:05,\"Asha \"\"Ash\"\" Rao\",5550003001,,Other,Card,200,\"'=2,5\",alpha manager",
        // A refund stays a number a spreadsheet can add up: no apostrophe in front of the minus.
        "AL-000008,2026-03-31 23:50,'=1+1,5550003002,1 month,New member,Cash,-500,Refund of AL-000002,alpha owner",
        "",
      ].join("\r\n"),
    );
  });

  it("is named after its period and never kept by a browser", async () => {
    const { headers } = await api("GET", `${PAYMENTS}?${MARCH}`, { token: owner });
    assert.equal(headers.get("Content-Disposition"), 'attachment; filename="payments-2026-03-01-to-2026-03-31.csv"');
    assert.equal(headers.get("Content-Type"), "text/csv; charset=utf-8");
    assert.equal(headers.get("Cache-Control"), "no-store");
  });

  it("follows the member's lead source, with no payment twice", async () => {
    const receipts = (query: string) => firstColumn(`${PAYMENTS}?${MARCH}&${query}`);
    assert.deepEqual(await receipts("source=google"), ["AL-000001", "AL-000006", "AL-000007"]);
    assert.deepEqual(await receipts("source=phone"), ["AL-000003"]);
    assert.deepEqual(await receipts("source=website"), [], "Asha's other lead, and the other gym's");
    assert.deepEqual(await receipts("source=google&method=card"), ["AL-000006", "AL-000007"]);
    assert.deepEqual(await receipts(`source=google&plan=${alpha.plans.month}`), ["AL-000001"]);
    assert.deepEqual(await receipts(`source=google&trainer=${uday}`), []);
  });

  it("holds the payments behind the revenue tile", async () => {
    const payload = await getTestPayload();
    const db = await dbOf({ payload, transactionID: undefined });
    // 1500 + 300 + 200 Asha; 4000 +Plus; and all of March: 1500 + 500 + 4000 + 1500 + 1500 + 300 + 200 - 500.
    const TOTALS: [query: string, total: number][] = [["source=google", 2_000], ["source=phone", 4_000], ["source=website", 0], ["", 9_000]];
    for (const [query, total] of TOTALS) {
      const lines = (await download(`${PAYMENTS}?${MARCH}&${query}`)).trimEnd().split("\r\n").slice(1);
      const inFile = lines.reduce((sum, line) => sum + Number(/,(?:Cash|UPI|Card|Bank transfer),(-?\d+),/.exec(line)?.[1]), 0);
      const filters = parseFilters(Object.fromEntries(new URLSearchParams(`${MARCH}&${query}`)), indiaDay());
      const { revenue, payments } = await moneyNumbers(db, alpha.id, filters);
      assert.deepEqual([inFile, revenue.current, lines.length], [total, total, payments.current], query);
    }
  });

  it("follows the filters in the address", async () => {
    const receipts = (query: string) => firstColumn(`${PAYMENTS}?${query}`);
    assert.deepEqual(await receipts(`${MARCH}&method=upi`), ["AL-000003"]);
    assert.deepEqual(await receipts(`${MARCH}&plan=${alpha.plans.quarter}`), ["AL-000003"]);
    assert.deepEqual(await receipts(`${MARCH}&trainer=${uday}`), ["AL-000004"]);
    assert.deepEqual(await receipts(`${MARCH}&method=cash&trainer=${alpha.users.trainer.id}`), ["AL-000001", "AL-000002", "AL-000008"]);
    assert.deepEqual(await receipts("from=2026-04-01&to=2026-04-01"), ["AL-000009"]);
    assert.deepEqual(await receipts("from=2026-02-28&to=2026-02-28"), ["AL-000010"]);
    assert.deepEqual(await receipts("from=2020-01-01&to=2020-01-31"), [], "only the headings when there is nothing");
  });
});

describe("the leads file", () => {
  it("is exactly this for March", async () => {
    assert.equal(
      await download(`${LEADS}?${MARCH}`),
      [
        "Name,Phone,Source,Stage,Goal,Enquired on,Next follow-up,Free trial on,Joined or lost on,Lost reason,Looked after by",
        "Nila,5550004002,Website,Trial booked,Get stronger,2026-03-01,2026-03-01,2026-03-04,,,alpha frontdesk",
        "\"'=cmd|\"\"x\"\", y\",5550004003,Walk-in,New,,2026-03-02,2026-03-02,,,,",
        "'+91 caller,5550004004,Phone,New,,2026-03-03,2026-03-03,,,,",
        "'-dash,5550004005,Instagram,New,,2026-03-04,2026-03-04,,,,",
        "'\t@tab,5550004006,Referral,New,,2026-03-05,2026-03-05,,,,",
        "Omar,5550004007,Google,Lost,,2026-03-31,2026-03-31,,2026-04-02,Stopped replying,",
        "",
      ].join("\r\n"),
    );
  });

  it("follows the period and the lead source, and no other filter", async () => {
    const names = (query: string) => firstColumn(`${LEADS}?${query}`);
    assert.deepEqual(await names(`${MARCH}&source=google`), ["Omar"]);
    assert.deepEqual(await names("from=2026-02-01&to=2026-04-30&source=google"), ["February lead", "Omar", "April lead"]);
    assert.deepEqual(await names(`from=2026-03-31&to=2026-03-31&trainer=${uday}&method=upi`), ["Omar"]);
  });
});

describe("the files hold one gym only", () => {
  it("whatever the address asks for", async () => {
    const claims = `gym=${bravo.id}&gymId=${bravo.id}&gym_id=${bravo.id}`;
    for (const path of [PAYMENTS, LEADS]) {
      const own = await download(`${path}?${MARCH}`);
      assert.equal(await download(`${path}?${MARCH}&${claims}`), own);
      assert.doesNotMatch(own, /bravo/i);
      const theirs = await download(`${path}?${MARCH}&${claims}`, await tokenOf(bravo.users.owner));
      assert.match(theirs, /Bravo/);
      assert.doesNotMatch(theirs, /alpha|AL-/);
    }
    assert.deepEqual(await firstColumn(`${PAYMENTS}?${MARCH}&plan=${bravo.plans.month}`), [], "the other gym's plan finds nothing");
    assert.deepEqual(await firstColumn(`${PAYMENTS}?${MARCH}&trainer=${bravo.users.trainer.id}`), []);
  });
});
