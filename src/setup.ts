import { apiKeyFrom, serverOrigin, type Access, type Account, type Collection, type CollectionAccess, type Server } from "./account.ts";

/** Every question resolves to undefined when the user cancels it. */
export interface Questions {
  input(title: string, placeholder: string): Promise<string | undefined>;
  secret(title: string): Promise<string | undefined>;
  select(title: string, options: string[]): Promise<string | undefined>;
}

const DONE = "Done";
const NEXT_ACCESS = new Map<Access | undefined, Access | undefined>([[undefined, "read"], ["read", "write"], ["write", undefined]]);
const ACCESS_LABELS = new Map<Access | undefined, string>([[undefined, "no access"], ["read", "read"], ["write", "read and write"]]);
const NOTIFY = "Yes, mentions, comments and shared documents (needs pi-inbox)";
const DO_NOT_NOTIFY = "No, only read and write";

async function askForServer(questions: Questions, saved: Server | undefined): Promise<Server | undefined> {
  const address = await questions.input(saved ? `Outline address (empty keeps ${saved.serverUrl})` : "Outline address", "https://outline.example.com");
  if (address === undefined || !(address.trim() || saved)) { return undefined; }
  const serverUrl = address.trim() ? serverOrigin(address) : saved!.serverUrl;
  const savedKey = saved?.serverUrl === serverUrl ? saved.apiKey : undefined;
  const answer = await questions.secret(savedKey ? "API key of the agent's account (empty keeps the saved one)" : "API key of the agent's account, or !command that prints it");
  return answer === undefined ? undefined : { serverUrl, apiKey: apiKeyFrom(answer.trim() || (savedKey ?? "")) };
}

async function askForCollections(questions: Questions, found: Collection[], saved: CollectionAccess[]): Promise<CollectionAccess[] | undefined> {
  if (found.length === 0) { throw new Error("The agent's account cannot open any collection. Give it access to one in Outline, then run /outline setup again."); }
  const chosen = new Map(saved.map(({ id, access }) => [id, access]));
  for (;;) {
    const options = found.map(({ id, name }, index) => `${index + 1}. ${name.replace(/\s+/g, " ")}: ${ACCESS_LABELS.get(chosen.get(id))}`);
    const collections = found.flatMap(collection => {
      const access = chosen.get(collection.id);
      return access ? [{ ...collection, access }] : [];
    });
    const answer = await questions.select("Collections for this project. Choose one to change its access", collections.length > 0 ? [...options, DONE] : options);
    if (answer === undefined) { return undefined; }
    if (answer === DONE) { return collections; }
    const picked = found[options.indexOf(answer)];
    if (!picked) { continue; }
    const next = NEXT_ACCESS.get(chosen.get(picked.id));
    if (next) { chosen.set(picked.id, next); } else { chosen.delete(picked.id); }
  }
}

async function askForNotify(questions: Questions, saved: boolean): Promise<boolean | undefined> {
  const answer = await questions.select("Bring Outline notifications into the inbox?", saved ? [NOTIFY, DO_NOT_NOTIFY] : [DO_NOT_NOTIFY, NOTIFY]);
  return answer === undefined ? undefined : answer === NOTIFY;
}

export async function askForAccount(
  questions: Questions,
  saved: Account | undefined,
  listCollections: (server: Server) => Promise<Collection[]>,
): Promise<Account | undefined> {
  const server = await askForServer(questions, saved);
  if (!server) { return undefined; }
  const savedCollections = saved?.serverUrl === server.serverUrl ? saved.collections : [];
  const collections = await askForCollections(questions, await listCollections(server), savedCollections);
  if (!collections) { return undefined; }
  const notify = await askForNotify(questions, saved?.notify ?? true);
  return notify === undefined ? undefined : { ...server, collections, notify };
}
