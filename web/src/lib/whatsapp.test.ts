import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { indiaDay, indiaDayStart, indiaTime, isDay } from "./india.ts";
import { whatsappBlock, whatsappLink, whatsappNumber } from "./whatsapp.ts";

describe("whatsapp button", () => {
  it("is blocked without consent, and for absence messages to under-18s", () => {
    assert.match(whatsappBlock({ messagesOk: false, under18: false }, "expiry") ?? "", /not agreed/);
    assert.match(whatsappBlock({ messagesOk: true, under18: true }, "absence") ?? "", /Under 18/);
    assert.equal(whatsappBlock({ messagesOk: true, under18: true }, "dues"), null);
    assert.equal(whatsappBlock({ messagesOk: true, under18: false }, "absence"), null);
  });

  it("opens a chat with the member, or with the demo number when one is set", () => {
    assert.deepEqual(whatsappNumber("5550000101"), { digits: "915550000101", demo: false });
    assert.deepEqual(whatsappNumber("5550000101", "9876500000"), { digits: "919876500000", demo: true });
    assert.equal(
      whatsappLink("915550000101", "Hi Arjun, your plan ends on 12 January 2027."),
      "https://wa.me/915550000101?text=Hi%20Arjun%2C%20your%20plan%20ends%20on%2012%20January%202027.",
    );
  });
});

describe("india time", () => {
  it("gives the Indian day either side of midnight, whatever the server timezone", () => {
    // 18:29 and 18:31 UTC are 23:59 and 00:01 in India.
    assert.equal(indiaDay(new Date("2027-01-11T18:29:00Z")), "2027-01-11");
    assert.equal(indiaDay(new Date("2027-01-11T18:31:00Z")), "2027-01-12");
    assert.equal(indiaTime(new Date("2027-01-11T18:31:00Z")), "00:01");
    assert.equal(indiaDayStart("2027-01-12").toISOString(), "2027-01-11T18:30:00.000Z");
  });

  it("accepts only real calendar days", () => {
    assert.ok(isDay("2028-02-29"));
    assert.ok(!isDay("2027-02-29"));
    assert.ok(!isDay("2027-1-5"));
    assert.ok(!isDay(20270105));
  });
});
