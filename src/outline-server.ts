import type { Collection, Server } from "./account.ts";
import { resolvedKey } from "./api-key.ts";

const PAGE_SIZE = 100;
const TIMEOUT_MS = 20_000;
const PROTOCOL_VERSION = "2025-06-18";

export interface Place {
  id: string;
  /** Missing for drafts and workspace templates that are in no collection. */
  collectionId: string | undefined;
}

export interface Notification {
  id: string;
  event: string;
  createdAt: string;
  actor?: { id: string; name: string };
  document?: { id: string; title: string; url: string };
  comment?: { id: string; parentCommentId: string | null; text: string };
  /** Outline leaves this empty for comments. */
  collectionId: string | null;
}

/** Outline understood the request and refused it, for example because a document does not exist. */
export class OutlineError extends Error {}

/** Finds out which collection something is in. IDs may be anything Outline accepts, such as a web address. */
export interface PlaceLookup {
  document(id: string): Promise<Place>;
  template(id: string): Promise<Place>;
  commentCollection(id: string, collectionIds: string[]): Promise<string | undefined>;
}

export interface NotificationSource {
  /** Oldest first. */
  unread(events: string[]): Promise<Notification[]>;
  setRead(id: string, read: boolean): Promise<void>;
}

interface ToolResult {
  content: { type: string; text: string }[];
  isError?: boolean;
}

interface Reply {
  result?: ToolResult;
  error?: { message: string };
}

export function describeError(error: unknown): string {
  if (!(error instanceof Error)) { return String(error); }
  if (error.name === "TimeoutError") { return "Outline did not answer in time."; }
  return error instanceof TypeError && error.message === "fetch failed" ? "Outline cannot be reached." : error.message;
}

function refusal(status: number): string | undefined {
  if (status === 401) { return "Outline refused the API key."; }
  if (status === 403 || (status >= 300 && status < 400)) { return "The request was blocked before it reached Outline. Let API keys through to /mcp in the login proxy, such as Cloudflare Access."; }
  if (status === 404) { return "This address has no Outline MCP server. Check the address, and that MCP is on in Outline's settings."; }
  if (status === 429) { return "Outline got too many requests. Try again later."; }
  return status >= 400 ? `Outline answered with status ${status}.` : undefined;
}

function parseReply(contentType: string, body: string): Reply {
  if (contentType.includes("application/json")) { return JSON.parse(body) as Reply; }
  const data = contentType.includes("text/event-stream") ? body.split(/\r?\n/).findLast(line => line.startsWith("data:")) : undefined;
  if (data === undefined) { throw new Error("That address is not an Outline MCP server."); }
  return JSON.parse(data.slice("data:".length)) as Reply;
}

function toPlace({ id, collectionId }: { id: string; collectionId?: string | null }): Place {
  return { id, collectionId: collectionId ?? undefined };
}

export class OutlineServer implements PlaceLookup, NotificationSource {
  readonly #server: Server;
  #key: Promise<string> | undefined;

  constructor(server: Server) {
    this.#server = server;
  }

  async collections(): Promise<Collection[]> {
    const found: Collection[] = [];
    for await (const page of this.#pages<Collection>("list_collections", {})) {
      found.push(...page.map(({ id, urlId, name }) => ({ id, urlId, name })));
    }
    return found;
  }

  async document(id: string): Promise<Place> {
    const { document } = await this.#first<{ document: { id: string; collectionId?: string | null } }>("fetch", { resource: "document", id, limit: 1 });
    return toPlace(document);
  }

  async template(id: string): Promise<Place> {
    return toPlace(await this.#first("fetch", { resource: "template", id, limit: 1 }));
  }

  async commentCollection(id: string, collectionIds: string[]): Promise<string | undefined> {
    for (const collectionId of collectionIds) {
      for await (const page of this.#pages<{ id: string }>("list_comments", { collectionId })) {
        if (page.some(comment => comment.id === id)) { return collectionId; }
      }
    }
    return undefined;
  }

  async unread(events: string[]): Promise<Notification[]> {
    const filters = [
      { field: "viewedAt", operator: "isNull" },
      { field: "event", operator: "in", value: events },
    ];
    const found = new Map<string, Notification>();
    for await (const page of this.#pages<Notification>("list_notifications", { filters })) {
      for (const item of page) { found.set(item.id, item); }
    }
    return [...found.values()].reverse();
  }

  /** A notification that no longer exists needs no change. */
  async setRead(id: string, read: boolean): Promise<void> {
    const { isError, content } = await this.#call("update_notifications", { ids: [id], read });
    const problem = content[0]?.text ?? "";
    if (isError && !/not found/i.test(problem)) { throw new Error(problem); }
  }

  async *#pages<T>(tool: string, input: object): AsyncGenerator<T[]> {
    let offset: number | undefined = 0;
    while (offset !== undefined) {
      const content = await this.#content(tool, { ...input, offset, limit: PAGE_SIZE });
      const items = content.map(({ text }) => JSON.parse(text)).filter(item => !Array.isArray(item)) as (T & { nextOffset?: number })[];
      yield items;
      offset = items.at(-1)?.nextOffset;
    }
  }

  async #first<T>(tool: string, input: object): Promise<T> {
    const [first] = await this.#content(tool, input);
    if (!first) { throw new Error("Outline sent an empty answer."); }
    return JSON.parse(first.text) as T;
  }

  async #content(tool: string, input: object): Promise<ToolResult["content"]> {
    const { isError, content } = await this.#call(tool, input);
    if (isError) { throw new OutlineError(content[0]?.text ?? "Outline reported an error."); }
    return content;
  }

  async #call(name: string, input: object): Promise<ToolResult> {
    const response = await fetch(`${this.#server.serverUrl}/mcp`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${await this.#resolvedKey()}`,
        Accept: "application/json, text/event-stream",
        "Content-Type": "application/json",
        "MCP-Protocol-Version": PROTOCOL_VERSION,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: input } }),
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 401) { this.#key = undefined; }
    const problem = refusal(response.status);
    if (problem) { throw new Error(problem); }
    const { result, error } = parseReply(response.headers.get("content-type") ?? "", await response.text());
    if (!result) { throw new Error(error?.message ?? "Outline sent an empty answer."); }
    return result;
  }

  #resolvedKey(): Promise<string> {
    if (!this.#key) {
      const key = resolvedKey(this.#server.apiKey);
      this.#key = key;
      key.catch(() => { this.#key = undefined; });
    }
    return this.#key;
  }
}
