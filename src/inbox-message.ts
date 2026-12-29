import type { InboxMessage } from "@ranalubis/pi-inbox/contract";
import type { Account } from "./account.ts";
import { MCP_NAME } from "./collection-guard.ts";
import type { Notification } from "./outline-server.ts";

export const SOURCE = "outline";

interface EventText {
  kind: string;
  action: string;
}

const MENTION = "mentioned you in";
const GROUP_MENTION = "mentioned your group in";

const EVENTS = new Map<string, EventText>([
  ["comments.mentioned", { kind: "mention", action: MENTION }],
  ["comments.group_mentioned", { kind: "mention", action: GROUP_MENTION }],
  ["documents.mentioned", { kind: "mention", action: MENTION }],
  ["documents.group_mentioned", { kind: "mention", action: GROUP_MENTION }],
  ["comments.create", { kind: "comment", action: "commented on" }],
  ["documents.add_user", { kind: "share", action: "shared with you" }],
  ["documents.add_owner", { kind: "assigned", action: "made you an owner of" }],
]);

export const WATCHED_EVENTS: readonly string[] = [...EVENTS.keys()];

const READ_FIRST = `Read the outline skill, then the document: fetch on the MCP server "${MCP_NAME}" with resource "document" and the ref's documentId as id.`;
const HOW_TO_ANSWER = `To answer, call create_comment on the MCP server "${MCP_NAME}" with every field of the ref and your answer as text.`;
const READ_ONLY = "The collection is read only for you, so tell the user in the session what you would answer.";

function refOf({ document, comment }: Notification): InboxMessage["ref"] {
  if (!document) { return undefined; }
  return { documentId: document.id, ...(comment ? { parentCommentId: comment.parentCommentId ?? comment.id } : {}) };
}

export function inboxMessage(notification: Notification, { collections }: Account): InboxMessage {
  const { id, event, createdAt, actor, document, comment, collectionId } = notification;
  const { kind, action } = EVENTS.get(event) ?? { kind: "notification", action: "changed" };
  const sender = actor?.name.trim() || "Someone";
  const writable = collections.some(collection => collection.id === collectionId && collection.access === "write");
  const ref = refOf(notification);
  return {
    source: SOURCE,
    kind,
    id,
    title: `${sender} ${action} ${document ? `"${document.title}"` : "a document"}`,
    body: comment?.text ?? "",
    sender,
    occurredAt: createdAt,
    ...(document ? { url: document.url } : {}),
    ...(ref ? { ref } : {}),
    note: `${READ_FIRST} ${writable ? HOW_TO_ANSWER : READ_ONLY}`,
  };
}
