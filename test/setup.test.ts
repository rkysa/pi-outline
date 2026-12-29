import assert from "node:assert/strict";
import { test } from "node:test";
import type { Collection, CollectionAccess } from "../src/account.ts";
import { askForAccount, type Questions } from "../src/setup.ts";
import { account, handbook, nth, specs } from "./helpers.ts";

type Answer = string | undefined;
const found: Collection[] = [handbook, specs].map(({ id, urlId, name }) => ({ id, urlId, name }));
const lists = (...collections: Collection[]) => async () => collections;

/** An answer to a list picks the option that contains it. */
function answering(...answers: Answer[]) {
  const asked: { title: string; options: string[] }[] = [];
  const next = (title: string, options: string[] = []) => { asked.push({ title, options }); assert.ok(answers.length > 0, `unexpected question: ${title}`); return answers.shift(); };
  const questions: Questions = {
    input: async title => next(title),
    secret: async title => next(title),
    select: async (title, options) => {
      const answer = next(title, options);
      if (answer === undefined) { return undefined; }
      const option = options.find(text => text.includes(answer));
      assert.ok(option, `no option ${answer} in ${options.join(", ")}`);
      return option;
    },
  };
  return { questions, asked, left: answers };
}

const first = ["https://outline.example.com/mcp", "ol_api_secret", "Specs", "Specs", "Handbook", "Done", "Yes"];
const sorted = (collections: CollectionAccess[] = []) => [...collections].sort((a, b) => b.name.localeCompare(a.name));

test("a first setup asks for the address, the key, the collections and notifications", async () => {
  const { questions, asked, left } = answering(...first);
  const result = await askForAccount(questions, undefined, lists(...found));
  assert.deepEqual({ ...result, collections: sorted(result?.collections) }, account);
  assert.deepEqual(left, []);
  assert.deepEqual(nth(asked, 2).options, ["1. Handbook: no access", "2. Specs: no access"]);
  assert.deepEqual(nth(asked, 5).options, ["1. Handbook: read", "2. Specs: read and write", "Done"]);
});

test("choosing a collection a third time takes the access away", async () => {
  const { questions } = answering("outline.example.com", "k", "Specs", "Specs", "Specs", "Handbook", "Done", "No");
  const result = await askForAccount(questions, undefined, lists(...found));
  assert.deepEqual(result?.collections, [handbook]);
  assert.equal(result?.notify, false);
});

test("empty answers keep what is saved, and renamed collections get their new name", async () => {
  const { questions, asked } = answering("", "", "Done", "Yes");
  const result = await askForAccount(questions, account, lists(...found.map(item => ({ ...item, name: `${item.name} 2` }))));
  assert.equal(result?.apiKey, account.apiKey);
  assert.deepEqual(sorted(result?.collections).map(({ name, access }) => [name, access]), [["Specs 2", "write"], ["Handbook 2", "read"]]);
  assert.ok(asked.every(({ title }) => !title.includes("ol_api_secret")));
});

test("a saved collection the key can no longer open is dropped", async () => {
  const { questions } = answering("", "", "Done", "Yes");
  const result = await askForAccount(questions, account, lists(specs));
  assert.deepEqual(result?.collections, [specs]);
});

test("the current notification choice comes first", async () => {
  const { questions, asked } = answering("", "", "Done", "No");
  await askForAccount(questions, { ...account, notify: false }, lists(...found));
  assert.match(nth(asked.at(-1)?.options, 0), /^No/);
});

test("a saved key is never sent to a different server", async () => {
  const { questions, asked } = answering("https://other.example.com", "");
  await assert.rejects(askForAccount(questions, account, async () => assert.fail("the key was used")), /API key/);
  assert.doesNotMatch(nth(asked, 1).title, /keeps/);
});

test("cancelling any question changes nothing", async () => {
  for (let count = 0; count < first.length; count++) {
    const { questions } = answering(...first.slice(0, count), undefined);
    assert.equal(await askForAccount(questions, undefined, lists(...found)), undefined, `cancelled at ${count}`);
  }
});

test("an account that sees no collections says what to do", async () => {
  const { questions } = answering("outline.example.com", "k");
  await assert.rejects(askForAccount(questions, undefined, lists()), /give.*access/i);
});
