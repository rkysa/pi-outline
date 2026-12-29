import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { authorizationHeader } from "../src/api-key.ts";
import { describeError, OutlineError, OutlineServer } from "../src/outline-server.ts";
import { handbook, nth, notification, specs, tempDir } from "./helpers.ts";

type Call = { name: string; arguments: Record<string, any> };
const page = (items: unknown[]) => ({ content: (items.length > 0 ? items : [[]]).map(item => ({ type: "text", text: JSON.stringify(item) })) });
const failure = (text: string) => ({ content: [{ type: "text", text }], isError: true });

async function http(t: TestContext, handler: (request: IncomingMessage, response: ServerResponse, body: string) => void): Promise<string> {
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", chunk => { body += chunk; }).on("end", () => handler(request, response, body));
  });
  await new Promise<void>(done => { server.listen(0, "127.0.0.1", done); });
  t.after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function serve(t: TestContext, answer: (call: Call) => unknown, { stream = false } = {}) {
  const calls: Call[] = [];
  const serverUrl = await http(t, (request, response, body) => {
    assert.equal(request.url, "/mcp");
    assert.equal(request.headers.authorization, "Bearer ol_api_secret");
    const { id, params } = JSON.parse(body);
    calls.push(params);
    const text = JSON.stringify({ jsonrpc: "2.0", id, result: answer(params) });
    response.writeHead(200, { "content-type": stream ? "text/event-stream" : "application/json" }).end(stream ? `event: message\ndata: ${text}\n\n` : text);
  });
  return { server: new OutlineServer({ serverUrl, apiKey: "ol_api_secret" }), calls };
}

async function answering(t: TestContext, status: number, headers: Record<string, string> = {}, text = "") {
  const serverUrl = await http(t, (_request, response) => { response.writeHead(status, headers).end(text); });
  return new OutlineServer({ serverUrl, apiKey: "ol_api_secret" });
}

test("collections are listed over several pages, as JSON or as an event stream", async t => {
  for (const stream of [false, true]) {
    const { server, calls } = await serve(t, ({ arguments: { offset } }) => offset === 0
      ? page([{ ...specs, description: "x", nextOffset: 100 }])
      : page([{ ...handbook }]), { stream });
    assert.deepEqual(await server.collections(), [specs, handbook].map(({ id, urlId, name }) => ({ id, urlId, name })));
    assert.deepEqual(calls.map(call => call.arguments), [{ offset: 0, limit: 100 }, { offset: 100, limit: 100 }]);
  }
});

test("an empty list is empty", async t => {
  const { server } = await serve(t, () => page([]));
  assert.deepEqual(await server.collections(), []);
});

test("the place of a document or template is looked up without its text", async t => {
  const { server, calls } = await serve(t, ({ arguments: { resource } }) => ({
    content: [
      { type: "text", text: JSON.stringify(resource === "document" ? { document: { id: "d1", collectionId: specs.id } } : { id: "t1", collectionId: null }) },
      { type: "text", text: "# not JSON" },
    ],
  }));
  assert.deepEqual(await server.document("checkout-spec-abc"), { id: "d1", collectionId: specs.id });
  assert.deepEqual(await server.template("t1"), { id: "t1", collectionId: undefined });
  assert.deepEqual(nth(calls, 0), { name: "fetch", arguments: { resource: "document", id: "checkout-spec-abc", limit: 1 } });
});

test("a comment is found in the collections it may be in", async t => {
  const { server, calls } = await serve(t, ({ arguments: { collectionId, offset } }) => {
    if (collectionId === specs.id) { return page([]); }
    return offset === 0 ? page([{ id: "c1", nextOffset: 100 }]) : page([{ id: "c2" }]);
  });
  assert.equal(await server.commentCollection("c2", [specs.id, handbook.id]), handbook.id);
  assert.equal(calls.length, 3);
  assert.equal(await server.commentCollection("c9", [specs.id, handbook.id]), undefined);
});

test("unread notifications are filtered by the server and come oldest first", async t => {
  const { server, calls } = await serve(t, () => page([notification("n2"), notification("n1")]));
  const found = await server.unread(["comments.mentioned"]);
  assert.deepEqual(found.map(({ id }) => id), ["n1", "n2"]);
  assert.deepEqual(nth(calls, 0).arguments.filters, [
    { field: "viewedAt", operator: "isNull" },
    { field: "event", operator: "in", value: ["comments.mentioned"] },
  ]);
});

test("read and unread are saved, and a notification that is gone needs no change", async t => {
  const { server, calls } = await serve(t, ({ arguments: { ids } }) => ids[0] === "gone" ? failure("One or more notifications were not found") : page([{ success: true }]));
  await server.setRead("n1", true);
  await server.setRead("n1", false);
  await server.setRead("gone", true);
  assert.deepEqual(calls.map(call => call.arguments), [{ ids: ["n1"], read: true }, { ids: ["n1"], read: false }, { ids: ["gone"], read: true }]);
});

test("Outline's own error text is passed on", async t => {
  const { server } = await serve(t, () => failure("Document doesn't exist with id: nope"));
  await assert.rejects(server.document("nope"), (error: Error) => error instanceof OutlineError && /doesn't exist with id: nope/.test(error.message));
});

test("answers that are not Outline's say what to check", async t => {
  await assert.rejects((await answering(t, 401)).collections(), /refused the API key/);
  await assert.rejects((await answering(t, 403)).collections(), /blocked.*\/mcp/i);
  await assert.rejects((await answering(t, 302, { location: "https://team.cloudflareaccess.com/" })).collections(), /blocked.*\/mcp/i);
  await assert.rejects((await answering(t, 404)).collections(), /MCP/);
  await assert.rejects((await answering(t, 429)).collections(), /too many requests/i);
  await assert.rejects((await answering(t, 500)).collections(), /500/);
  await assert.rejects((await answering(t, 200, { "content-type": "text/html" }, "<html>")).collections(), /not an Outline/);
  await assert.rejects((await answering(t, 200, { "content-type": "application/json" }, '{"error":{"message":"Bad tool"}}')).collections(), /Bad tool/);
});

test("connection problems are described", () => {
  assert.match(describeError(new TypeError("fetch failed")), /cannot be reached/);
  assert.match(describeError(new DOMException("x", "TimeoutError")), /in time/);
  assert.equal(describeError("odd"), "odd");
});

test("a key command runs once, and again after the key is refused", async t => {
  const file = join(tempDir(t), "key");
  writeFileSync(file, "old\n");
  let requests = 0;
  const serverUrl = await http(t, (request, response, body) => {
    requests++;
    if (request.headers.authorization !== "Bearer new") { response.writeHead(401).end(); return; }
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ id: JSON.parse(body).id, result: page([]) }));
  });
  const server = new OutlineServer({ serverUrl, apiKey: `!cat '${file}'` });
  await assert.rejects(server.collections(), /refused the API key/);
  writeFileSync(file, "new\n");
  await server.collections();
  writeFileSync(file, "unused\n");
  await server.collections();
  assert.equal(requests, 3);
});

test("a failing key command is reported without its output", async () => {
  const server = new OutlineServer({ serverUrl: "http://127.0.0.1:1", apiKey: "!echo hunter2; echo hunter2 >&2; exit 3" });
  await assert.rejects(server.collections(), (error: Error) => /command/.test(error.message) && !error.message.includes("hunter2"));
});

test("pi gets a header it can use for a plain key and for a command", () => {
  assert.equal(authorizationHeader("ol_api_secret"), "Bearer ol_api_secret");
  const header = authorizationHeader(`!printf '%s\\n' "ol_api_x" # my key`);
  assert.ok(header.startsWith("!"));
  assert.equal(execFileSync("/bin/sh", ["-c", header.slice(1)], { encoding: "utf8" }), "Bearer ol_api_x");
});
