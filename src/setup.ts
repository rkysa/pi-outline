import { apiKeyFrom, serverOrigin, type Account, type Server } from "./account.ts";

/** Every question resolves to undefined when the user cancels it. */
export interface Questions {
  input(title: string, placeholder: string): Promise<string | undefined>;
  secret(title: string): Promise<string | undefined>;
  select(title: string, options: string[]): Promise<string | undefined>;
}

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

async function askForNotify(questions: Questions, saved: boolean): Promise<boolean | undefined> {
  const answer = await questions.select("Bring Outline notifications into the inbox?", saved ? [NOTIFY, DO_NOT_NOTIFY] : [DO_NOT_NOTIFY, NOTIFY]);
  return answer === undefined ? undefined : answer === NOTIFY;
}

export async function askForAccount(
  questions: Questions,
  saved: Account | undefined,
  check: (server: Server) => Promise<void>,
): Promise<Account | undefined> {
  const server = await askForServer(questions, saved);
  if (!server) { return undefined; }
  await check(server);
  const notify = await askForNotify(questions, saved?.notify ?? true);
  return notify === undefined ? undefined : { ...server, notify };
}
