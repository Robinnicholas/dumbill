import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isMatch, phoneDigits } from "./search.ts";

const imran = { name: "Imran Hussain", phone: "5241342280" };
const simran = { name: "Simran Kaur", phone: "5405267657" };

describe("finding a member", () => {
  it("matches the start of a word in the name", () => {
    assert.equal(isMatch(imran, "imran"), true);
    assert.equal(isMatch(imran, "HUS"), true);
    assert.equal(isMatch(simran, "imran"), false);
  });

  it("takes several words in any order, with any spaces", () => {
    assert.equal(isMatch(imran, " imran   hu "), true);
    assert.equal(isMatch(imran, "hussain im"), true);
    assert.equal(isMatch(imran, "imran kaur"), false);
  });

  it("matches digits anywhere in the phone, with or without +91 and spaces", () => {
    assert.equal(isMatch(imran, "2280"), true);
    assert.equal(isMatch(imran, "+91 52413 42280"), true);
    assert.equal(isMatch(simran, "2280"), false);
  });

  it("finds nobody by signs alone", () => {
    assert.equal(isMatch(imran, "+"), false);
    assert.equal(isMatch(imran, "%"), false);
    assert.equal(phoneDigits("flat 4"), null);
  });
});
