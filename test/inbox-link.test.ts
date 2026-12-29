import assert from "node:assert/strict";
import { test } from "node:test";
import type { InboxMessage, PushRequest, PushResult, ReadyEvent } from "@ranalubis/pi-inbox/contract";
import { InboxLink } from "../src/inbox-link.ts";

const message: InboxMessage = { source: "outline", kind: "mention", id: "n1", title: "Title", body: "Hello", sender: "Lake", occurredAt: "2026-12-28T10:00:00.000Z" };
const noted: InboxMessage = { ...message, note: "Stop here" };
const inBody: InboxMessage = { ...message, body: "Hello\n\nStop here" };
const ready = (features?: string[]): ReadyEvent => ({ protocol: 1, projectRoot: "/work/shop", ...(features ? { features } : {}) });

function setup(answer?: PushResult) {
  const received: InboxMessage[] = [];
  const link = new InboxLink({
    emit: (channel, data) => {
      assert.equal(channel, "inbox:push");
      const request = data as PushRequest;
      received.push(request.message);
      if (answer) { request.ack?.(answer); }
    },
  });
  return { link, received };
}

test("the inbox's answer is returned, and no answer means that there is no inbox", () => {
  assert.deepEqual(setup({ status: "duplicate" }).link.push(message), { status: "duplicate" });
  assert.deepEqual(setup().link.push(message), { status: "closed" });
});

test("an inbox that supports notes gets the note separately", () => {
  const { link, received } = setup();
  link.ready(ready(["other", "note"]));
  link.push(noted);
  link.push(message);
  assert.deepEqual(received, [noted, message]);
});

test("an inbox without features gets the note at the end of the text", () => {
  const { link, received } = setup();
  link.ready(ready());
  link.push(noted);
  link.push(message);
  assert.deepEqual(received, [inBody, message]);
});

test("the note follows the inbox that announced itself last", () => {
  const { link, received } = setup();
  for (const features of [["note"], undefined, ["other"], ["note"]]) {
    link.ready(ready(features));
    link.push(noted);
  }
  assert.deepEqual(received, [noted, inBody, inBody, noted]);
});
