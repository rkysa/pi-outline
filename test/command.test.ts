import assert from "node:assert/strict";
import { test } from "node:test";
import { completeAction, parseAction } from "../src/command.ts";

test("an empty command shows the status, an unknown one is not guessed", () => {
  assert.equal(parseAction(""), "status");
  assert.equal(parseAction(" Setup "), "setup");
  assert.equal(parseAction("collections"), undefined);
});

test("actions are completed", () => {
  assert.deepEqual(completeAction("s")?.map(({ value }) => value), ["status", "setup"]);
  assert.equal(completeAction("x"), null);
});
