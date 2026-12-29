import assert from "node:assert/strict";
import { test } from "node:test";
import { inboxMessage, WATCHED_EVENTS } from "../src/inbox-message.ts";
import { account, handbook, notification, specs } from "./helpers.ts";

test("a mention in a comment can be answered from the message", () => {
  const message = inboxMessage(notification("n1", { collectionId: specs.id }), account);
  assert.deepEqual({ ...message, note: undefined }, {
    source: "outline", kind: "mention", id: "n1", title: 'Ana mentioned you in "Checkout spec"', body: "Is this still true?", sender: "Ana",
    occurredAt: "2026-12-29T10:00:00.000Z", url: "https://outline.example.com/doc/checkout-spec-abc",
    ref: { documentId: "d1", parentCommentId: "c1" }, note: undefined,
  });
  assert.match(message.note ?? "", /create_comment.*outline_agent/);
});

test("an answer to a reply goes to the thread, because replies cannot be nested", () => {
  const { ref } = inboxMessage(notification("n1", { comment: { id: "c2", parentCommentId: "c1", text: "Yes" } }), account);
  assert.equal(ref?.parentCommentId, "c1");
});

test("in a read-only collection the agent is not told to comment", () => {
  const { note = "" } = inboxMessage(notification("n1", { collectionId: handbook.id }), account);
  assert.doesNotMatch(note, /create_comment/);
  assert.match(note, /read only/);
});

test("every watched event becomes a message, even without its details", () => {
  for (const event of WATCHED_EVENTS) {
    const message = inboxMessage(notification("n1", { event, actor: undefined, document: undefined, comment: undefined }), account);
    assert.match(message.title, /^Someone \w+.* a document$/, event);
    assert.match(message.kind, /^[a-z]+$/, event);
    assert.ok((message.note ?? "").length <= 500, event);
  }
});

test("ordinary edits do not wake the agent", () => {
  for (const event of ["documents.update", "documents.publish", "revisions.create", "reactions.create"]) { assert.ok(!WATCHED_EVENTS.includes(event), event); }
});
