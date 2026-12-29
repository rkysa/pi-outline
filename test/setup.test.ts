import assert from "node:assert/strict";
import { test } from "node:test";
import type { Server } from "../src/account.ts";
import { askForAccount, type Questions } from "../src/setup.ts";
import { account, nth } from "./helpers.ts";

type Answer = string | undefined;

/** An answer to a list picks the option that starts with it. */
function answering(...answers: Answer[]) {
  const asked: { title: string; options: string[] }[] = [];
  const checked: Server[] = [];
  const next = (title: string, options: string[] = []) => { asked.push({ title, options }); assert.ok(answers.length > 0, `unexpected question: ${title}`); return answers.shift(); };
  const questions: Questions = {
    input: async title => next(title),
    secret: async title => next(title),
    select: async (title, options) => {
      const answer = next(title, options);
      return answer === undefined ? undefined : options.find(text => text.startsWith(answer));
    },
  };
  const check = async (server: Server) => { checked.push(server); };
  return { questions, asked, checked, check, left: answers };
}

const first = ["https://outline.example.com/mcp", "ol_api_secret", "Yes"];

test("a first setup asks for the address, the key and notifications, and checks the key", async () => {
  const { questions, check, checked, left } = answering(...first);
  assert.deepEqual(await askForAccount(questions, undefined, check), account);
  assert.deepEqual(checked, [{ serverUrl: account.serverUrl, apiKey: account.apiKey }]);
  assert.deepEqual(left, []);
});

test("empty answers keep what is saved, without showing the key", async () => {
  const { questions, check, asked } = answering("", "", "Yes");
  assert.deepEqual(await askForAccount(questions, account, check), account);
  assert.ok(asked.every(({ title }) => !title.includes("ol_api_secret")));
});

test("the current notification choice comes first", async () => {
  const { questions, check, asked } = answering("", "", "No");
  assert.equal((await askForAccount(questions, { ...account, notify: false }, check))?.notify, false);
  assert.match(nth(asked.at(-1)?.options, 0), /^No/);
});

test("a saved key is never sent to a different server", async () => {
  const { questions, check, checked, asked } = answering("https://other.example.com", "");
  await assert.rejects(askForAccount(questions, account, check), /API key/);
  assert.deepEqual(checked, []);
  assert.doesNotMatch(nth(asked, 1).title, /keeps/);
});

test("a key that does not work ends the setup", async () => {
  const { questions, left } = answering(...first);
  await assert.rejects(askForAccount(questions, undefined, async () => { throw new Error("refused"); }), /refused/);
  assert.deepEqual(left, ["Yes"]);
});

test("cancelling any question changes nothing", async () => {
  for (let count = 0; count < first.length; count++) {
    const { questions, check } = answering(...first.slice(0, count), undefined);
    assert.equal(await askForAccount(questions, undefined, check), undefined, `cancelled at ${count}`);
  }
});
