import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import type { InboxMessage, PushResult } from "@ranalubis/pi-inbox/contract";
import { OutlineError, type Notification } from "../src/outline-server.ts";
import { NotificationWatcher, POLL_MS } from "../src/notification-watcher.ts";
import { account, handbook, notification, specs } from "./helpers.ts";

const settle = async () => { for (let turn = 0; turn < 3; turn++) { await new Promise<void>(done => { setImmediate(done); }); } };

function setup(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pushed: string[] = [], messages: InboxMessage[] = [], lookups: string[] = [];
  const places = new Map<string, string | undefined>([["d1", specs.id], ["d-guide", handbook.id], ["d-salary", "elsewhere"], ["d-draft", undefined]]);
  const box = { unread: [] as Notification[], result: { status: "accepted" } as PushResult, failure: undefined as Error | undefined, lookupFailure: undefined as Error | undefined, updates: 0, checks: 0 };
  const watcher = new NotificationWatcher({
    account,
    source: {
      unread: async () => { box.checks++; if (box.failure) { throw box.failure; } return box.unread; },
      setRead: async () => {},
      document: async id => {
        lookups.push(id);
        if (box.lookupFailure) { throw box.lookupFailure; }
        if (!places.has(id)) { throw new OutlineError(`Document doesn't exist with id: ${id}`); }
        return { id, collectionId: places.get(id) };
      },
    },
    push: (message: InboxMessage) => { pushed.push(message.id); messages.push(message); return box.result; },
    updated: () => { box.updates++; },
  });
  t.after(() => watcher.stop());
  const poll = async () => { t.mock.timers.tick(POLL_MS); await settle(); };
  return { watcher, pushed, messages, lookups, box, poll };
}

test("unread notifications are pushed once", async t => {
  const { watcher, pushed, box, poll } = setup(t);
  box.unread = [notification("n1"), notification("n2")];
  assert.deepEqual(watcher.status(), { checked: false, problem: undefined });
  watcher.start();
  await settle();
  await poll();
  assert.deepEqual(pushed, ["n1", "n2"]);
  assert.deepEqual(watcher.status(), { checked: true, problem: undefined });
});

test("a notification the inbox did not take is tried again", async t => {
  const { watcher, pushed, box, poll } = setup(t);
  box.unread = [notification("n1")];
  box.result = { status: "failed", reason: "disk full" };
  watcher.start();
  await settle();
  assert.match(watcher.status().problem ?? "", /disk full/);
  box.result = { status: "accepted" };
  await poll();
  await poll();
  assert.deepEqual(pushed, ["n1", "n1"]);
  assert.equal(watcher.status().problem, undefined);
});

test("a problem is shown until a check succeeds", async t => {
  const { watcher, box, poll } = setup(t);
  box.failure = new TypeError("fetch failed");
  watcher.start();
  await settle();
  assert.match(watcher.status().problem ?? "", /cannot be reached/);
  box.failure = undefined;
  await poll();
  assert.equal(watcher.status().problem, undefined);
  assert.equal(box.updates, 2);
});

test("nothing is checked or pushed after stopping", async t => {
  const { watcher, pushed, box, poll } = setup(t);
  box.unread = [notification("n1")];
  watcher.start();
  watcher.stop();
  await settle();
  await poll();
  assert.deepEqual(pushed, []);
  assert.equal(box.checks, 1);
  assert.equal(box.updates, 0);
});

const about = (id: string) => ({ document: { id, title: "T", url: `https://outline.example.com/doc/${id}` } });

test("Outline leaves the collection of a comment empty, so the document's collection counts", async t => {
  const { watcher, pushed, messages, lookups, box, poll } = setup(t);
  box.unread = [
    notification("other", about("d-salary")), notification("draft", about("d-draft")), notification("gone", about("d-gone")),
    notification("nowhere", { document: undefined }), notification("known", { collectionId: "elsewhere" }),
    notification("readable", about("d-guide")), notification("writable"),
  ];
  watcher.start();
  await settle();
  await poll();
  assert.deepEqual(pushed, ["readable", "writable"]);
  assert.deepEqual(messages.map(({ note }) => /create_comment/.test(note ?? "")), [false, true]);
  assert.deepEqual(lookups, ["d-salary", "d-draft", "d-gone", "d-guide", "d1"]);
  assert.equal(watcher.status().problem, undefined);
});

test("a lookup that fails for another reason is tried again", async t => {
  const { watcher, pushed, box, poll } = setup(t);
  box.unread = [notification("n1")];
  box.lookupFailure = new TypeError("fetch failed");
  watcher.start();
  await settle();
  assert.match(watcher.status().problem ?? "", /cannot be reached/);
  box.lookupFailure = undefined;
  await poll();
  assert.deepEqual(pushed, ["n1"]);
});
