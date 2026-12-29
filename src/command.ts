import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import type { AutocompleteItem } from "@earendil-works/pi-tui";
import type { Account, AccountFile } from "./account.ts";
import { describeError, OutlineServer } from "./outline-server.ts";
import { SecretPrompt } from "./secret-prompt.ts";
import type { OutlineSession } from "./session.ts";
import { askForAccount, type Questions } from "./setup.ts";

export type OutlineAction = "status" | "setup" | "connect" | "disconnect" | "forget";

const DESCRIPTIONS = new Map<OutlineAction, string>([
  ["status", "Show the connection and the collections the account can open"],
  ["setup", "Set the address, API key and notifications"],
  ["connect", "Connect again with the saved settings"],
  ["disconnect", "Take the Outline tools away in this session"],
  ["forget", "Remove this project's Outline settings and API key"],
]);

const NOT_SET_UP = "Outline is not set up for this project. Use /outline setup.";

export const USAGE = `Use /outline ${[...DESCRIPTIONS.keys()].join(" | ")}`;

export function parseAction(args: string): OutlineAction | undefined {
  const word = args.trim().toLowerCase() || "status";
  return [...DESCRIPTIONS.keys()].find(action => action === word);
}

export function completeAction(prefix: string): AutocompleteItem[] | null {
  const typed = prefix.trim().toLowerCase();
  const items = [...DESCRIPTIONS].filter(([action]) => action.startsWith(typed)).map(([value, description]) => ({ value, label: value, description }));
  return items.length > 0 ? items : null;
}

const questionsIn = ({ ui }: ExtensionCommandContext): Questions => ({
  input: (title, placeholder) => ui.input(title, placeholder),
  select: (title, options) => ui.select(title, options),
  secret: title => ui.custom<string | undefined>((tui, theme, _keybindings, done) => new SecretPrompt({ title, theme, done, requestRender: () => tui.requestRender() })),
});

const describeCollections = (names: string[]): string => names.length > 0
  ? `Collections its account can open: ${names.map(name => name.replace(/\s+/g, " ")).join(", ")}`
  : "Its account cannot open any collection yet. Give it access in Outline.";

/** Setup must stay possible when the saved file is damaged. */
function savedAccount(file: AccountFile): Account | undefined {
  try { return file.load(); } catch { return undefined; }
}

function describeNotifications(session: OutlineSession, { notify }: Account): string {
  if (!notify) { return "Notifications: off"; }
  if (!session.ownsInbox) { return "Notifications: on, but not in this session, because it does not own the project's inbox"; }
  return `Notifications: ${session.notificationProblem ?? "on"}`;
}

async function setup(ctx: ExtensionCommandContext, session: OutlineSession): Promise<string> {
  const { file } = session;
  let names: string[] = [];
  const account = await askForAccount(questionsIn(ctx), savedAccount(file), async server => { names = await new OutlineServer(server).collectionNames(); });
  if (!account) { return "Nothing was changed."; }
  session.use(account);
  return `The agent can use Outline now.\n${describeCollections(names)}\n${describeNotifications(session, account)}\nThe API key is saved in ${file.path}, readable only by you.`;
}

async function describeStatus(session: OutlineSession): Promise<string> {
  const account = session.file.load();
  if (!account) { return NOT_SET_UP; }
  if (!session.connected) { return `${account.serverUrl}\nNot connected. Use /outline connect.`; }
  const collections = await new OutlineServer(account).collectionNames().then(describeCollections, describeError);
  return `${account.serverUrl}\n${collections}\n${describeNotifications(session, account)}`;
}

function forget(session: OutlineSession): string {
  const removed = session.file.remove();
  session.disconnect();
  return removed ? "This project's Outline settings and API key were deleted from this computer. Delete the key in Outline too if you no longer need it." : NOT_SET_UP;
}

function perform(action: OutlineAction, ctx: ExtensionCommandContext, session: OutlineSession): string | Promise<string> {
  switch (action) {
    case "status": return describeStatus(session);
    case "setup": return setup(ctx, session);
    case "connect": return session.connect() ? "The agent can use Outline again." : NOT_SET_UP;
    case "disconnect": return session.disconnect() ? "Disconnected. The agent has no Outline tools until you connect again." : "Outline was not connected.";
    case "forget": return forget(session);
  }
}

export async function runAction(action: OutlineAction, ctx: ExtensionCommandContext, session: OutlineSession): Promise<void> {
  try {
    ctx.ui.notify(await perform(action, ctx, session), "info");
  } catch (error) {
    ctx.ui.notify(describeError(error), "error");
  }
}
