import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import type { TestContext } from "node:test";
import { handbook, specs } from "../helpers.ts";

export const API_KEY = "ol_api_secret";
export const PRIVATE = "99999999-9999-4999-8999-999999999999";
const TOOLS = [
  "list_collections", "list_documents", "list_users", "fetch", "create_document", "update_document", "delete_collection", "create_comment", "list_comments",
  "list_notifications", "update_notifications",
];

interface StoredDocument { id: string; collectionId: string; title: string; text: string }
interface StoredNotification { id: string; read: boolean; [field: string]: unknown }
type Input = Record<string, any>;

export function mention(id: string): StoredNotification {
  return {
    id, read: false, event: "comments.mentioned", createdAt: "2026-12-29T10:00:00.000Z", actor: { id: "u1", name: "Ana" }, collectionId: null,
    document: { id: "d-spec", title: "Checkout spec", url: "https://outline.example.com/doc/d-spec" },
    comment: { id: "c1", parentCommentId: null, text: "Is this still true?" },
  };
}

async function bodyOf(request: IncomingMessage): Promise<Input> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) { chunks.push(chunk as Buffer); }
  return JSON.parse(Buffer.concat(chunks).toString());
}

const texts = (...items: unknown[]) => ({ content: items.map(item => ({ type: "text", text: typeof item === "string" ? item : JSON.stringify(item) })) });
interface Filter { field: string; operator: string; value?: unknown[] }

/** Like Outline, an "in" filter never matches an empty field. */
function matches(item: StoredNotification, { field, operator, value }: Filter): boolean {
  if (field === "viewedAt" && operator === "isNull") { return !item.read; }
  if (operator === "in") { return value?.includes(item[field]) ?? false; }
  throw new Error(`unexpected filter ${field} ${operator}`);
}

const list = (items: unknown[]) => items.length > 0 ? texts(...items) : texts([]);

/** The parts of Outline's MCP server that pi-outline uses. */
export async function fakeOutline(t: TestContext, notifications: StoredNotification[] = []) {
  const calls: { name: string; arguments: Input }[] = [];
  const documents: StoredDocument[] = [
    { id: "d-spec", collectionId: specs.id, title: "Checkout spec", text: "Pay first." },
    { id: "d-guide", collectionId: handbook.id, title: "Guide", text: "Be kind." },
    { id: "d-salary", collectionId: PRIVATE, title: "Salaries", text: "Top secret." },
  ];

  function call(name: string, input: Input): unknown {
    calls.push({ name, arguments: input });
    switch (name) {
      case "list_collections": return list([handbook, specs].map(({ id, urlId, name: title }) => ({ id, urlId, name: title })));
      case "list_documents": return list(documents.filter(({ collectionId }) => !input.collectionId || collectionId === input.collectionId));
      case "list_notifications": return list(notifications.filter(item => (input.filters as Filter[]).every(filter => matches(item, filter))));
      case "update_notifications":
        for (const item of notifications.filter(({ id }) => input.ids.includes(id))) { item.read = input.read; }
        return texts({ success: true });
      case "fetch": {
        const document = documents.find(({ id }) => id === input.id);
        return document ? texts({ document }, document.text) : { ...texts(`Document doesn't exist with id: ${input.id}`), isError: true };
      }
      default: return texts({ success: true });
    }
  }

  function result({ method, params }: Input): unknown {
    switch (method) {
      case "initialize": return { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "fake", version: "1" } };
      case "tools/list": return { tools: TOOLS.map(name => ({ name, description: name, inputSchema: { type: "object", properties: {}, additionalProperties: true } })) };
      case "tools/call": return call(params.name, params.arguments);
      default: return {};
    }
  }

  const http = createServer(async (request, response) => {
    if (request.headers.authorization !== `Bearer ${API_KEY}`) { response.writeHead(401).end(); return; }
    if (request.method !== "POST") { response.writeHead(405).end(); return; }
    const message = await bodyOf(request);
    if (message.id === undefined) { response.writeHead(202).end(); return; }
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: result(message) }));
  });
  await new Promise<void>(done => { http.listen(0, "127.0.0.1", done); });
  t.after(() => { http.closeAllConnections(); http.close(); });
  return { url: `http://127.0.0.1:${(http.address() as AddressInfo).port}`, calls, notifications };
}
