// The demo WhatsApp number in Gym settings. While it is set, every WhatsApp button opens a chat with it,
// so a wrong one means a dead link or a stranger's chat.
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { loadGymSettings } from "../src/admin/data.ts";
import { whatsappNumber } from "../src/lib/whatsapp.ts";
import { call, createGym, getTestPayload, graphql, resetDatabase, shutdown, sql, type TestGym, tokenOf } from "./helpers.ts";

let gym: TestGym;
let owner: string;

before(async () => {
  gym = await createGym(await resetDatabase(), "alpha");
  owner = await tokenOf(gym.users.owner);
});

after(shutdown);

const save = (body: Record<string, unknown>) => call("PATCH", `/api/gyms/${gym.id}`, { token: owner, body });
const stored = async () => (await sql<{ number: string | null }>("select demo_whatsapp_number as number from gyms where id = $1", [gym.id]))[0].number;

describe("the demo WhatsApp number", () => {
  beforeEach(() => sql("update gyms set demo_whatsapp_number = '9000000001' where id = $1", [gym.id]));

  const ACCEPTED = {
    "98765 00000": "9876500000",
    " 9876500000 ": "9876500000",
    "098765 00000": "9876500000",
    "919876500000": "9876500000",
    "+91 98765 00000": "9876500000",
    "+91 9 8 7 6 5 0 0 0 0 0": "9876500000",
    "059990 00123": "5999000123",
    "91987 65432": "9198765432",
  };
  for (const [typed, number] of Object.entries(ACCEPTED)) {
    it(`"${typed}" is kept as ${number}, and the buttons open that chat`, async () => {
      const reply = await save({ demoWhatsappNumber: typed });
      assert.equal(reply.status, 200, reply.text);
      assert.deepEqual([await stored(), reply.body.doc!.demoWhatsappNumber], [number, number]);
      const { demoWhatsappNumber } = await loadGymSettings(await getTestPayload(), gym.id);
      assert.deepEqual(whatsappNumber("5550000101", demoWhatsappNumber), { digits: `91${number}`, demo: true });
    });
  }

  const REFUSED = ["12345", "my number", "98765 0000x", "447700900123", "+44 7700 900123", "+65 9123 4567", "98765000001", "+91 98765 000001", "12345 67890", "98765 00000, 98765 00001", 12345, true];
  for (const typed of REFUSED) {
    it(`${JSON.stringify(typed)} is refused beside the field, and the old number stays`, async () => {
      const reply = await save({ demoWhatsappNumber: typed });
      assert.equal(reply.status, 400, reply.text);
      const { errors } = (reply.body.errors![0] as unknown as { data: { errors: { path: string; message: string }[] } }).data;
      assert.deepEqual(errors.map(({ path, message }) => [path, message]), [["demoWhatsappNumber", "Enter a 10-digit Indian mobile number, or leave this empty."]]);
      assert.equal(await stored(), "9000000001");
    });
  }

  it("is refused in GraphQL and in a bulk edit as well", async () => {
    const gql = await graphql(`mutation { updateGym(id: "${gym.id}", data: { demoWhatsappNumber: "12345" }) { id } }`, owner);
    assert.match(gql.text, /10-digit Indian mobile number|invalid/);
    await call("PATCH", `/api/gyms?where[id][equals]=${gym.id}`, { token: owner, body: { demoWhatsappNumber: "12345" } });
    assert.equal(await stored(), "9000000001");
  });

  it("can be emptied", async () => {
    for (const empty of ["", "   ", null]) {
      await sql("update gyms set demo_whatsapp_number = '9000000001' where id = $1", [gym.id]);
      const reply = await save({ demoWhatsappNumber: empty });
      assert.equal(reply.status, 200, reply.text);
      assert.equal(await stored(), null);
    }
    assert.deepEqual(whatsappNumber("5550000101", await stored()), { digits: "915550000101", demo: false });
  });

  it("stays when something else is saved", async () => {
    assert.equal((await save({ address: "1 Test Road" })).status, 200);
    assert.equal(await stored(), "9000000001");
  });
});
