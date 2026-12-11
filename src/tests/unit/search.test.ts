import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { searchRegex } from "../../utils/search";

describe("searchRegex", () => {
  it("treats user search text as a literal substring", () => {
    const matcher = searchRegex("a.*b");
    assert.equal(matcher.test("prefix a.*b suffix"), true);
    assert.equal(matcher.test("prefix axxb suffix"), false);
  });
});
