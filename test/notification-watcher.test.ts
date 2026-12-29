import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import type { InboxMessage, PushResult } from "@ranalubis/pi-inbox/contract";
import type { Notification } from "../src/outline-server.ts";
import { NotificationWatcher, POLL_MS } from "../src/notification-watcher.ts";
import { account, handbook, notification, specs } from "./helpers.ts";

const settle = () => new Promise<void>(done => { setImmediate(done); });

function setup(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pushed: string[] = [];
  const box = { unread: [] as Notification[], result: { status: "accepted" } as PushResult, failure: undefined as Error | undefined, updates: 0, asked: [] as string[][] };
  const watcher = new NotificationWatcher({
    account,
    source: {
      unread: async collectionIds => { box.asked.push(collectionIds); if (box.failure) { throw box.failure; } return box.unread; },
      setRead: async () => {},
    },
    push: (message: InboxMessage) => { pushed.push(message.id); return box.result; },
    updated: () => { box.updates++; },
  });
  t.after(() => watcher.stop());
  const poll = async () => { t.mock.timers.tick(POLL_MS); await settle(); };
  return { watcher, pushed, box, poll };
}

test("unread notifications of the chosen collections are pushed once", async t => {
  const { watcher, pushed, box, poll } = setup(t);
  box.unread = [notification("n1"), notification("n2")];
  assert.deepEqual(watcher.status(), { checked: false, problem: undefined });
  watcher.start();
  await settle();
  await poll();
  assert.deepEqual(pushed, ["n1", "n2"]);
  assert.deepEqual(box.asked[0], [specs.id, handbook.id]);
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
  assert.equal(box.asked.length, 1);
  assert.equal(box.updates, 0);
});
