import assert from "node:assert/strict";
import { test } from "node:test";
import type { CollectionAccess } from "../src/account.ts";
import { CollectionGuard, HIDDEN_TOOLS, MCP_NAME } from "../src/collection-guard.ts";
import type { Place } from "../src/outline-server.ts";
import { handbook, specs } from "./helpers.ts";

const PRIVATE = "99999999-9999-4999-8999-999999999999";
const documents = new Map<string, Place>([
  ["spec", { id: "d-spec", collectionId: specs.id }],
  ["guide", { id: "d-guide", collectionId: handbook.id }],
  ["salary", { id: "d-salary", collectionId: PRIVATE }],
  ["loose", { id: "d-loose", collectionId: undefined }],
]);
const templates = new Map<string, Place>([
  ["shared", { id: "t-shared", collectionId: undefined }],
  ["ours", { id: "t-ours", collectionId: handbook.id }],
  ["theirs", { id: "t-theirs", collectionId: PRIVATE }],
]);
const comments = new Map([["c-spec", specs.id], ["c-guide", handbook.id], ["c-salary", PRIVATE]]);

function find(places: Map<string, Place>, id: string): Place {
  const place = places.get(id);
  if (!place) { throw new Error(`Document doesn't exist with id: ${id}`); }
  return place;
}

function guarding(collections: CollectionAccess[] = [specs, handbook], trashed = new Set<string>()) {
  const guard = new CollectionGuard(collections, {
    document: async id => find(trashed.has(id) ? new Map() : documents, id),
    template: async id => find(templates, id),
    commentCollection: async (id, among) => among.find(collectionId => comments.get(id) === collectionId),
  });
  return (tool: string, input: Record<string, unknown> = {}) => guard.refusal(`mcp__${MCP_NAME}__${tool}`, input);
}

type Case = [tool: string, input: Record<string, unknown>];

const allowed: Case[] = [
  ["list_documents", { collectionId: handbook.id, query: "tax" }],
  ["list_collection_documents", { collectionId: handbook.id }],
  ["list_comments", { documentId: "guide" }],
  ["list_comments", { collectionId: handbook.id }],
  ["list_templates", { collectionId: handbook.id }],
  ["list_users", {}],
  ["get_document_changes", { id: "guide", from: "P1D" }],
  ["fetch", { resource: "document", id: "guide" }],
  ["fetch", { resource: "collection", id: handbook.id }],
  ["fetch", { resource: "user", id: "current_user" }],
  ["fetch", { resource: "template", id: "shared" }],
  ["fetch", { resource: "template", id: "ours" }],
  ["create_document", { title: "A", collectionId: specs.id }],
  ["create_document", { title: "A", parentDocumentId: "spec", templateId: "ours" }],
  ["update_document", { id: "spec", text: "B" }],
  ["update_document", { id: "spec", publish: true, collectionId: specs.id }],
  ["move_document", { id: "spec", parentDocumentId: "spec" }],
  ["move_document", { id: "spec", index: 0 }],
  ["delete_document", { id: "spec" }],
  ["restore_document", { id: "spec" }],
  ["create_comment", { documentId: "spec", text: "Hi" }],
  ["update_comment", { id: "c-spec", status: "resolved" }],
  ["delete_comment", { id: "c-spec" }],
  ["create_attachment", { name: "a.png" }],
];

const readOnly: Case[] = [
  ["create_document", { title: "A", collectionId: handbook.id }],
  ["create_document", { title: "A", parentDocumentId: "guide" }],
  ["create_document", { title: "A", collectionId: specs.id, parentDocumentId: "guide" }],
  ["update_document", { id: "guide", text: "B" }],
  ["update_document", { id: "spec", collectionId: handbook.id }],
  ["move_document", { id: "guide", collectionId: specs.id }],
  ["move_document", { id: "spec", collectionId: handbook.id }],
  ["move_document", { id: "spec", parentDocumentId: "guide" }],
  ["delete_document", { id: "guide" }],
  ["restore_document", { id: "guide" }],
  ["restore_document", { id: "spec", collectionId: handbook.id }],
  ["create_comment", { documentId: "guide", text: "Hi" }],
  ["update_comment", { id: "c-guide", text: "Hi" }],
  ["delete_comment", { id: "c-guide" }],
];

const outside: Case[] = [
  ["list_documents", {}],
  ["list_documents", { query: "salary" }],
  ["list_documents", { collectionId: "" }],
  ["list_documents", { collectionId: null }],
  ["list_documents", { collectionId: [specs.id, PRIVATE] }],
  ["list_documents", { collectionId: PRIVATE }],
  ["list_documents", { collectionId: "personal" }],
  ["list_collection_documents", { collectionId: PRIVATE }],
  ["list_comments", {}],
  ["list_comments", { documentId: "salary" }],
  ["list_comments", { documentId: "salary", collectionId: specs.id }],
  ["list_comments", { documentId: "spec", collectionId: PRIVATE }],
  ["list_templates", {}],
  ["get_document_changes", { id: "salary", from: "P1D" }],
  ["fetch", { resource: "document", id: "salary" }],
  ["fetch", { resource: "document", id: "loose" }],
  ["fetch", { resource: "document" }],
  ["fetch", { resource: "collection", id: PRIVATE }],
  ["fetch", { resource: "template", id: "theirs" }],
  ["fetch", { resource: "attachment", id: "a1" }],
  ["fetch", { resource: "share", id: "s1" }],
  ["fetch", {}],
  ["create_document", { title: "A" }],
  ["create_document", { title: "A", collectionId: "personal" }],
  ["create_document", { title: "A", collectionId: PRIVATE }],
  ["create_document", { title: "A", collectionId: specs.id, parentDocumentId: "salary" }],
  ["create_document", { title: "A", collectionId: specs.id, templateId: "theirs" }],
  ["update_document", { id: "salary", text: "B" }],
  ["update_document", { id: "spec", collectionId: PRIVATE }],
  ["move_document", { id: "salary", collectionId: specs.id }],
  ["move_document", { id: "spec", collectionId: PRIVATE }],
  ["move_document", { id: "spec", collectionId: "personal" }],
  ["delete_document", { id: "salary" }],
  ["restore_document", { id: "spec", collectionId: PRIVATE }],
  ["create_comment", { documentId: "salary", text: "Hi" }],
  ["update_comment", { id: "c-salary", text: "Hi" }],
  ["delete_comment", { id: "c-salary" }],
  ["delete_comment", {}],
  ["list_collections", {}],
  ["create_collection", { name: "A" }],
  ["update_collection", { id: specs.id, name: "A" }],
  ["delete_collection", { id: specs.id }],
  ["list_notifications", {}],
  ["update_notifications", { ids: ["n1"], read: true }],
  ["tool_of_a_later_version", { collectionId: specs.id }],
];

const label = ([tool, input]: Case) => `${tool} ${JSON.stringify(input)}`;

test("work inside the chosen collections is allowed", async () => {
  const check = guarding();
  for (const call of allowed) { assert.equal(await check(...call), undefined, label(call)); }
});

test("a read-only collection cannot be changed", async () => {
  const check = guarding();
  for (const call of readOnly) { assert.match(await check(...call) ?? "allowed", /read only|not found/i, label(call)); }
});

test("everything outside the chosen collections is refused, and so are unknown tools", async () => {
  const check = guarding();
  for (const call of outside) { assert.ok(await check(...call), label(call)); }
});

test("files can be uploaded only when something may be changed", async () => {
  assert.match(await guarding([handbook])("create_attachment", { name: "a.png" }) ?? "", /read only/i);
});

test("a refusal names the collections the agent may use", async () => {
  const reason = await guarding()("list_documents") ?? "";
  for (const part of [specs.id, "Specs", handbook.id, "Handbook", "collectionId"]) { assert.ok(reason.includes(part), part); }
});

test("a refusal does not reveal where a document is", async () => {
  assert.ok(!(await guarding()("fetch", { resource: "document", id: "salary" }))?.includes(PRIVATE));
});

test("the call goes on with the ID that was checked", async () => {
  const input = { documentId: "spec", text: "Hi" };
  await guarding()("create_comment", input);
  assert.deepEqual(input, { documentId: "d-spec", text: "Hi" });
  for (const id of [specs.urlId, `https://outline.example.com/collection/specs-${specs.urlId}`, `https://outline.example.com/collection/specs-${specs.urlId}/recent?id=${PRIVATE}`]) {
    const listing = { collectionId: id };
    assert.equal(await guarding()("list_documents", listing), undefined, id);
    assert.equal(listing.collectionId, specs.id);
  }
});

test("a lookup that fails refuses the call and says why", async () => {
  assert.match(await guarding()("fetch", { resource: "document", id: "gone" }) ?? "", /doesn't exist with id: gone/);
});

test("from the trash, only a document the agent deleted itself can be restored", async () => {
  const trashed = new Set<string>();
  const check = guarding([specs, handbook], trashed);
  assert.equal(await check("delete_document", { id: "spec" }), undefined);
  for (const id of ["spec", "d-spec", "salary"]) { trashed.add(id); }
  for (const id of ["spec", "d-spec"]) {
    const input = { id };
    assert.equal(await check("restore_document", input), undefined, id);
    assert.equal(input.id, "d-spec");
  }
  assert.match(await check("restore_document", { id: "spec", collectionId: handbook.id }) ?? "", /read only/);
  assert.match(await check("restore_document", { id: "salary" }) ?? "", /doesn't exist.*deleted in this session.*web page/);
  assert.match(await guarding([specs], trashed)("restore_document", { id: "spec" }) ?? "", /web page/);
});

test("a refused deletion does not make a document restorable", async () => {
  const trashed = new Set<string>();
  const check = guarding([specs, handbook], trashed);
  assert.ok(await check("delete_document", { id: "salary" }));
  trashed.add("salary");
  assert.ok(await check("restore_document", { id: "salary" }));
});

test("other tools are none of its business", async () => {
  const guard = new CollectionGuard([specs], { document: assert.fail, template: assert.fail, commentCollection: assert.fail });
  assert.equal(await guard.refusal("bash", { command: "ls" }), undefined);
  assert.equal(await guard.refusal("mcp__outline__list_documents", {}), undefined);
});

test("tools the agent must never use are hidden as well", () => {
  assert.deepEqual([...HIDDEN_TOOLS].sort(), ["create_collection", "delete_collection", "list_collections", "list_notifications", "update_collection", "update_notifications"]);
});
