import { getAgentDir, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { ChangedEvent, ReadyEvent } from "@ranalubis/pi-inbox/contract";
import { AccountFile, accountPath, type Account } from "./account.ts";
import { completeAction, parseAction, runAction, USAGE } from "./command.ts";
import { InboxLink } from "./inbox-link.ts";
import { MCP_NAME, mcpServer } from "./mcp-server.ts";
import { findProjectRoot } from "./project.ts";
import { OutlineSession } from "./session.ts";

const STATUS_KEY = "outline";

export default function outline(pi: ExtensionAPI): void {
  let ui: ExtensionContext["ui"] | undefined;
  const inbox = new InboxLink(pi.events);

  function offerTools(account: Account | undefined): void {
    if (account) { pi.registerMcpServer(MCP_NAME, mcpServer(account)); } else { pi.unregisterMcpServer(MCP_NAME); }
  }

  const session = new OutlineSession({
    openFile: projectRoot => new AccountFile(accountPath(getAgentDir(), projectRoot)),
    host: {
      push: message => inbox.push(message),
      offerTools,
      setStatus: text => ui?.setStatus(STATUS_KEY, text),
      error: text => ui?.notify(text, "error"),
    },
  });

  pi.events.on("inbox:ready", data => {
    inbox.ready(data as ReadyEvent);
    session.inboxReady();
  });
  pi.events.on("inbox:closed", () => session.inboxClosed());
  pi.events.on("inbox:changed", data => { void session.changed(data as ChangedEvent); });

  pi.on("session_start", (_event, ctx) => {
    ui = ctx.ui;
    session.start(findProjectRoot(ctx.cwd));
  });
  pi.on("session_shutdown", () => session.stop());

  pi.registerCommand("outline", {
    description: "Connect this project to an Outline wiki",
    getArgumentCompletions: completeAction,
    handler: async (args, ctx) => {
      const action = parseAction(args);
      if (!action) { ctx.ui.notify(USAGE, "warning"); return; }
      await runAction(action, ctx, session);
    },
  });
}
