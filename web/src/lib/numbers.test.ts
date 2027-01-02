import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { wholeNumber } from "./numbers.ts";

describe("a typed amount", () => {
  it("reads whole rupees, with or without commas and a rupee sign", () => {
    assert.equal(wholeNumber("1500"), 1500);
    assert.equal(wholeNumber(" 1,500 "), 1500);
    assert.equal(wholeNumber("1,00,000"), 100000);
    assert.equal(wholeNumber("₹ 1,500"), 1500);
    assert.equal(wholeNumber("0"), 0);
  });

  it("refuses everything else instead of turning it into another amount", () => {
    for (const text of ["", " ", "-100", "1000.50", "1500.00", "1,5", "1,50", ",500", "15 00", "1e3", "abc", "15oo", "0x10", "9".repeat(20)]) {
      assert.equal(wholeNumber(text), null, text);
    }
  });
});
