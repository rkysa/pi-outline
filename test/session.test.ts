import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { test, type TestContext } from "node:test";
import type { ChangedEvent, ChangedState } from "@ranalubis/pi-inbox/contract";
import { AccountFile, accountPath, type Account } from "../src/account.ts";
import { MCP_NAME } from "../src/collection-guard.ts";
import { OutlineSession } from "../src/session.ts";
import { account, handbook, nth, specs, tempDir } from "./helpers.ts";

const projectRoot = "/work/shop";
const quiet: Account = { ...account, notify: false };

function setup(t: TestContext, saved: Account | undefined = account) {
  const file = new AccountFile(accountPath(tempDir(t), projectRoot));
  if (saved) { file.save(saved); }
  const watchers: { running: boolean; updated(): void }[] = [];
  const statuses: (string | undefined)[] = [], errors: string[] = [], tools: (Account | undefined)[] = [], reads: string[] = [];
  const box = { failure: undefined as Error | undefined, status: { checked: false, problem: undefined as string | undefined } };
  const session = new OutlineSession({
    openFile: root => { assert.equal(root, projectRoot); return file; },
    host: {
      push: () => ({ status: "accepted" }),
      setStatus: text => statuses.push(text),
      error: text => errors.push(text),
      offerTools: item => tools.push(item),
    },
    openServer: () => ({
      document: async id => ({ id, collectionId: handbook.id }),
      template: async id => ({ id, collectionId: undefined }),
      commentCollection: async () => undefined,
      unread: async () => [],
      setRead: async (id, read) => { if (box.failure) { throw box.failure; } reads.push(`${id} ${read}`); },
    }),
    openWatcher: ({ updated }) => {
      const made = { running: false, updated, start: () => { made.running = true; }, stop: () => { made.running = false; }, status: () => box.status };
      watchers.push(made);
      return made;
    },
  });
  return { session, file, watchers, errors, tools, reads, box, status: () => statuses.at(-1) };
}

function change(state: ChangedState, changes: Partial<ChangedEvent> = {}) {
  let acks = 0;
  const event: ChangedEvent = { source: "outline", id: "n1", state, by: "agent", ack: () => { acks++; }, ...changes };
  return { event, acks: () => acks };
}

test("every session gets the tools, but only the owner of the inbox gets notifications", t => {
  const { session, watchers, tools, status } = setup(t);
  session.start(projectRoot);
  assert.deepEqual(tools, [account]);
  assert.equal(watchers.length, 0);
  assert.equal(status(), "outline");
  session.inboxReady();
  assert.equal(nth(watchers, 0).running, true);
  session.inboxClosed();
  assert.equal(nth(watchers, 0).running, false);
  assert.equal(tools.length, 1);
  assert.equal(status(), "outline");
});

test("the inbox may be ready before the session starts", t => {
  const { session, watchers } = setup(t);
  session.inboxReady();
  assert.equal(watchers.length, 0);
  session.start(projectRoot);
  assert.equal(nth(watchers, 0).running, true);
});

test("notifications can be off", t => {
  const { session, watchers, tools, status } = setup(t, quiet);
  session.start(projectRoot);
  session.inboxReady();
  assert.deepEqual(tools, [quiet]);
  assert.equal(watchers.length, 0);
  assert.equal(status(), "outline");
});

test("nothing happens in a project without an account", t => {
  const { session, tools, errors, status } = setup(t);
  session.stop();
  const empty = setup(t, undefined);
  empty.file.remove();
  empty.session.start(projectRoot);
  empty.session.inboxReady();
  assert.deepEqual([tools, errors, empty.tools, empty.errors], [[], [], [], []]);
  assert.equal(status(), undefined);
  assert.equal(empty.status(), undefined);
});

test("the status line follows the notifications", t => {
  const { session, watchers, box, status } = setup(t);
  session.start(projectRoot);
  session.inboxReady();
  assert.equal(status(), "outline: connecting");
  box.status = { checked: true, problem: "Outline cannot be reached." };
  nth(watchers, 0).updated();
  assert.equal(status(), "outline: Outline cannot be reached.");
  box.status = { checked: true, problem: undefined };
  nth(watchers, 0).updated();
  assert.equal(status(), "outline");
  session.disconnect();
  assert.equal(status(), "outline: off");
});

test("tool calls are checked against the collections, and refused while disconnected", async t => {
  const { session } = setup(t);
  const call = (tool: string, input: Record<string, unknown>) => session.refusal(`mcp__${MCP_NAME}__${tool}`, input);
  assert.ok(await call("list_users", {}));
  assert.equal(await session.refusal("bash", {}), undefined);
  session.start(projectRoot);
  assert.equal(await call("list_documents", { collectionId: specs.id }), undefined);
  assert.match(await call("update_document", { id: "d1" }) ?? "", /read only/);
  session.disconnect();
  assert.ok(await call("list_users", {}));
});

test("read, dismissed and unread are saved in Outline, then acknowledged", async t => {
  const { session, reads } = setup(t);
  session.start(projectRoot);
  session.inboxReady();
  for (const state of ["read", "dismissed", "unread"] as const) {
    const { event, acks } = change(state);
    await session.changed(event);
    assert.equal(acks(), 1);
  }
  assert.deepEqual(reads, ["n1 true", "n1 true", "n1 false"]);
});

test("a change that cannot be saved is not acknowledged, and other sources are ignored", async t => {
  const { session, box, reads } = setup(t);
  const early = change("read");
  await session.changed(early.event);
  session.start(projectRoot);
  box.failure = new Error("offline");
  const failed = change("read");
  await session.changed(failed.event);
  box.failure = undefined;
  const other = change("read", { source: "chatto" });
  await session.changed(other.event);
  assert.deepEqual([early.acks(), failed.acks(), other.acks()], [0, 0, 0]);
  assert.deepEqual(reads, []);
});

test("new settings replace the connection", t => {
  const { session, file, watchers, tools } = setup(t);
  session.start(projectRoot);
  session.inboxReady();
  const next = { ...account, collections: [handbook] };
  session.use(next);
  assert.equal(nth(watchers, 0).running, false);
  assert.equal(nth(watchers, 1).running, true);
  assert.deepEqual(tools, [account, undefined, next]);
  assert.deepEqual(file.load(), next);
});

test("ending the session closes everything", t => {
  const { session, watchers, tools } = setup(t);
  session.start(projectRoot);
  session.inboxReady();
  session.stop();
  assert.equal(nth(watchers, 0).running, false);
  assert.equal(tools.at(-1), undefined);
  assert.throws(() => session.file, /not started/);
});

test("damaged settings are reported and nothing is opened", t => {
  const { session, file, tools, errors, status } = setup(t);
  writeFileSync(file.path, "{");
  session.start(projectRoot);
  assert.deepEqual(tools, []);
  assert.match(nth(errors, 0), /\/outline setup/);
  assert.equal(status(), "outline: off");
});
