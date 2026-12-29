import assert from "node:assert/strict";
import { test } from "node:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { SecretPrompt } from "../src/secret-prompt.ts";

const theme = { fg: (_color: string, text: string) => text, bold: (text: string) => text } as unknown as Theme;

function open() {
  const results: (string | undefined)[] = [];
  const prompt = new SecretPrompt({ title: "API key", theme, done: value => results.push(value), requestRender: () => {} });
  return { prompt, results };
}

test("the key is never drawn, whether typed or pasted", () => {
  const { prompt, results } = open();
  prompt.handleInput("\x1b[200~ol_api_secret\x1b[201~");
  prompt.handleInput("7");
  const drawn = prompt.render(60).join("\n");
  assert.ok(!drawn.includes("ol_") && !drawn.includes("7"));
  assert.ok(drawn.includes("•".repeat(14)));
  prompt.handleInput("\r");
  assert.deepEqual(results, ["ol_api_secret7"]);
});

test("escape cancels", () => {
  const { prompt, results } = open();
  prompt.handleInput("ol_");
  prompt.handleInput("\x1b");
  assert.deepEqual(results, [undefined]);
});

test("it fits any width", () => {
  const { prompt } = open();
  prompt.handleInput("x".repeat(200));
  for (const width of [1, 10, 40, 120]) {
    for (const line of prompt.render(width)) { assert.ok(visibleWidth(line) <= width, `${width}: ${line}`); }
  }
});
