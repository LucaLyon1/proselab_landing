import { test } from "node:test";
import assert from "node:assert/strict";
import { parseModelJson, toTraitList, isValidEmail } from "./model-json.ts";

test("parses raw JSON", () => {
  assert.deepEqual(parseModelJson('{"a":1}'), { a: 1 });
});

test("parses JSON wrapped in a json code fence", () => {
  assert.deepEqual(parseModelJson('```json\n{"a":1}\n```'), { a: 1 });
});

test("parses JSON wrapped in a plain code fence", () => {
  assert.deepEqual(parseModelJson('```\n{"a":1}\n```'), { a: 1 });
});

test("parses JSON with a preamble and trailing remark", () => {
  assert.deepEqual(
    parseModelJson('Here is the analysis:\n{"a":{"b":2}}\nHope that helps!'),
    { a: { b: 2 } },
  );
});

test("parses fenced JSON with a preamble", () => {
  assert.deepEqual(
    parseModelJson('Sure:\n```json\n{"narrative":"You write {like} Woolf"}\n```'),
    { narrative: "You write {like} Woolf" },
  );
});

test("throws on non-JSON", () => {
  assert.throws(() => parseModelJson("I cannot analyse this."), /not valid JSON/);
});

test("toTraitList handles arrays, strings and junk", () => {
  assert.deepEqual(toTraitList(["a", " b "]), ["a", "b"]);
  assert.deepEqual(toTraitList("a, b"), ["a", "b"]);
  assert.deepEqual(toTraitList(undefined), []);
});

test("isValidEmail", () => {
  assert.equal(isValidEmail("reader@example.com"), true);
  assert.equal(isValidEmail(" reader@example.com "), true);
  assert.equal(isValidEmail("nope"), false);
  assert.equal(isValidEmail(undefined), false);
});
