import type { Access, CollectionAccess } from "./account.ts";
import { describeError, type Place, type PlaceLookup } from "./outline-server.ts";

/** Not "outline": a server with the same name in the user's mcp.json would replace this one. */
export const MCP_NAME = "outline_agent";
const TOOL_PREFIX = `mcp__${MCP_NAME}__`;

export const HIDDEN_TOOLS: readonly string[] = [
  "list_collections", "create_collection", "update_collection", "delete_collection", "list_notifications", "update_notifications",
];

type Input = Record<string, unknown>;
type Rule = (input: Input) => Promise<void> | void;

class Refusal extends Error {}

export const isOutlineTool = (toolName: string): boolean => toolName.startsWith(TOOL_PREFIX);

/** Outline treats an empty text like a missing one. */
const isGiven = (value: unknown): boolean => value !== undefined && value !== null && value !== "";

const collectionUrlId = (text: string): string | undefined => /\/collection\/(?:[^/?#]*-)?([^-/?#]+)/.exec(text)?.[1];

export function describeCollection({ name, id, access }: CollectionAccess): string {
  return `${name.replace(/\s+/g, " ")} (${id}, ${access === "write" ? "read and write" : "read only"})`;
}

/**
 * Keeps the agent in the chosen collections, because an Outline API key opens everything its account can see.
 * A tool without a rule is refused, so a new Outline version cannot open a way around it.
 */
export class CollectionGuard {
  readonly #collections: CollectionAccess[];
  readonly #lookup: PlaceLookup;
  readonly #rules: ReadonlyMap<string, Rule>;
  /** Outline does not say where a trashed document came from, so the places of deleted ones are kept. */
  readonly #deleted = new Map<string, Place>();

  constructor(collections: CollectionAccess[], lookup: PlaceLookup) {
    this.#collections = collections;
    this.#lookup = lookup;
    this.#rules = new Map<string, Rule>([
      ["list_documents", input => this.#collection(input, "collectionId", "read")],
      ["list_collection_documents", input => this.#collection(input, "collectionId", "read")],
      ["list_templates", input => this.#collection(input, "collectionId", "read")],
      ["list_comments", input => this.#either(input, "documentId", "read")],
      ["list_users", () => {}],
      ["get_document_changes", input => this.#document(input, "id", "read")],
      ["fetch", input => this.#fetch(input)],
      ["create_document", async input => {
        await this.#either(input, "parentDocumentId", "write");
        if (isGiven(input.templateId)) { await this.#template(input, "templateId"); }
      }],
      ["update_document", input => this.#documentAndTarget(input)],
      ["move_document", input => this.#documentAndTarget(input)],
      ["restore_document", input => this.#restore(input)],
      ["delete_document", input => this.#delete(input)],
      ["create_comment", input => this.#document(input, "documentId", "write")],
      ["update_comment", input => this.#comment(input)],
      ["delete_comment", input => this.#comment(input)],
      ["create_attachment", () => { if (this.#writable().length === 0) { throw this.#readOnly(); } }],
    ]);
  }

  /** Why the call must not go ahead, or undefined. IDs in `input` are replaced by the ones that were checked. */
  async refusal(toolName: string, input: Input): Promise<string | undefined> {
    if (!isOutlineTool(toolName)) { return undefined; }
    const rule = this.#rules.get(toolName.slice(TOOL_PREFIX.length));
    if (!rule) { return "This Outline tool is not available in this project."; }
    try {
      await rule(input);
      return undefined;
    } catch (error) {
      return error instanceof Refusal ? error.message : `The document's collection could not be checked: ${describeError(error)}`;
    }
  }

  async #fetch(input: Input): Promise<void> {
    switch (input.resource) {
      case "document": return this.#document(input, "id", "read");
      case "collection": return this.#collection(input, "id", "read");
      case "template": return this.#template(input, "id");
      case "user": return undefined;
      case "attachment": throw new Refusal("Attachments cannot be opened, because Outline does not say which collection they belong to. Ask the user to open them on the web page.");
      default: throw new Refusal("This kind of resource is not available in this project.");
    }
  }

  async #documentAndTarget(input: Input): Promise<void> {
    await this.#document(input, "id", "write");
    await this.#target(input);
  }

  async #delete(input: Input): Promise<void> {
    const given = this.#text(input, "id");
    const place = await this.#lookup.document(given);
    input.id = this.#allowPlace(place, "write");
    this.#deleted.set(given, place).set(place.id, place);
  }

  async #restore(input: Input): Promise<void> {
    const id = this.#text(input, "id");
    const place = await this.#lookup.document(id).catch((error: unknown) => {
      const deleted = this.#deleted.get(id);
      if (!deleted) { throw new Refusal(`${describeError(error)}. From the trash you can restore only documents you deleted in this session. Ask the user to restore others on the web page.`); }
      return deleted;
    });
    input.id = this.#allowPlace(place, "write");
    await this.#target(input);
  }

  async #target(input: Input): Promise<void> {
    if (isGiven(input.collectionId)) { this.#collection(input, "collectionId", "write"); }
    if (isGiven(input.parentDocumentId)) { await this.#document(input, "parentDocumentId", "write"); }
  }

  /** At least one of the document and `collectionId`, and both when both are given. */
  async #either(input: Input, documentField: string, need: Access): Promise<void> {
    const hasDocument = isGiven(input[documentField]);
    if (hasDocument) { await this.#document(input, documentField, need); }
    if (!hasDocument || isGiven(input.collectionId)) { this.#collection(input, "collectionId", need); }
  }

  #collection(input: Input, field: string, need: Access): void {
    const value = input[field];
    if (typeof value !== "string" || value === "") { throw this.#outside(`Pass ${field}.`); }
    const urlId = collectionUrlId(value);
    const found = this.#collections.find(collection => collection.id === value || collection.urlId === (urlId ?? value));
    if (!found) { throw this.#outside(`${field} is a different one.`); }
    this.#allow(found, need);
    input[field] = found.id;
  }

  async #document(input: Input, field: string, need: Access): Promise<void> {
    input[field] = this.#allowPlace(await this.#lookup.document(this.#text(input, field)), need);
  }

  async #template(input: Input, field: string): Promise<void> {
    const place = await this.#lookup.template(this.#text(input, field));
    input[field] = place.collectionId === undefined ? place.id : this.#allowPlace(place, "read");
  }

  async #comment(input: Input): Promise<void> {
    const writable = this.#writable().map(({ id }) => id);
    if (await this.#lookup.commentCollection(this.#text(input, "id"), writable) === undefined) {
      throw this.#outside("The comment was not found in one that you may change.");
    }
  }

  #allowPlace({ id, collectionId }: Place, need: Access): string {
    const found = this.#collections.find(collection => collection.id === collectionId);
    if (!found) { throw this.#outside("This one is somewhere else."); }
    this.#allow(found, need);
    return id;
  }

  #allow({ access }: CollectionAccess, need: Access): void {
    if (need === "write" && access !== "write") { throw this.#readOnly(); }
  }

  #text(input: Input, field: string): string {
    const value = input[field];
    if (typeof value !== "string" || value === "") { throw new Refusal(`Pass ${field}.`); }
    return value;
  }

  #writable(): CollectionAccess[] {
    return this.#collections.filter(({ access }) => access === "write");
  }

  #readOnly(): Refusal {
    return new Refusal(`That collection is read only in this project. ${this.#overview()}`);
  }

  #outside(problem: string): Refusal {
    return new Refusal(`This project may use only its own collections. ${problem} ${this.#overview()}`);
  }

  #overview(): string {
    return `Collections: ${this.#collections.map(describeCollection).join("; ")}. The user can change this with /outline setup.`;
  }
}
