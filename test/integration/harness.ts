import { mkdirSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { TestContext } from "node:test";
import { fauxProvider, type FauxResponseStep } from "@earendil-works/pi-ai";
import {
  createAgentSession, createCodemodeExtension, createMcpExtension, DefaultResourceLoader, ModelRuntime, SessionManager, SettingsManager,
  type AgentSession, type ExtensionAPI, type ExtensionFactory, type ExtensionUIContext,
} from "@earendil-works/pi-coding-agent";
import type { Component, TUI } from "@earendil-works/pi-tui";
import outline from "../../src/index.ts";
import { tempDir } from "../helpers.ts";

function setEnvironment(t: TestContext, name: string, value: string): void {
  const previous = process.env[name];
  process.env[name] = value;
  t.after(() => {
    if (previous === undefined) { delete process.env[name]; } else { process.env[name] = previous; }
  });
}

export function gitProject(t: TestContext) {
  const base = realpathSync(tempDir(t));
  const cwd = join(base, "shop"), agentDir = join(base, "agent");
  mkdirSync(cwd);
  mkdirSync(agentDir);
  mkdirSync(join(cwd, ".git"));
  setEnvironment(t, "PI_CODING_AGENT_DIR", agentDir);
  setEnvironment(t, "HOME", base);
  return { cwd, agentDir };
}

export interface StartOptions {
  cwd: string;
  agentDir: string;
  responses?: FauxResponseStep[];
  /** Answers for the questions of `/outline`, in order. For a list, part of the option. */
  answers?: string[];
  /** Loads pi-outline from this package folder, as pi does, instead of from the source. */
  packageRoot?: string;
  withInbox?: boolean;
}

const plainTheme = { fg: (_color: string, text: string) => text, bold: (text: string) => text };
const inboxRoot = dirname(dirname(fileURLToPath(import.meta.resolve("@ranalubis/pi-inbox"))));

export async function startPi(t: TestContext, { cwd, agentDir, responses = [], answers = [], packageRoot, withInbox = true }: StartOptions) {
  const model = fauxProvider({ tokensPerSecond: 100_000 });
  model.setResponses(responses);
  const modelRuntime = await ModelRuntime.create({ authPath: join(agentDir, "auth.json"), modelsPath: join(agentDir, "models.json") });
  modelRuntime.registerNativeProvider(model.provider);
  const settingsManager = SettingsManager.inMemory({ compaction: { enabled: false } });
  let api: ExtensionAPI | undefined;
  const probe: ExtensionFactory = pi => { api = pi; };
  const resourceLoader = new DefaultResourceLoader({ cwd, agentDir, settingsManager, additionalExtensionPaths: [...(withInbox ? [inboxRoot] : []), ...(packageRoot ? [packageRoot] : [])], extensionFactories: [createCodemodeExtension(), createMcpExtension(), ...(packageRoot ? [] : [outline]), probe] });
  await resourceLoader.reload();
  const { session } = await createAgentSession({
    cwd, agentDir, model: model.getModel(), modelRuntime, resourceLoader, settingsManager, sessionManager: SessionManager.inMemory(cwd),
  });
  const errors: string[] = [], notices: string[] = [], statuses = new Map<string, string | undefined>();
  const uiContext = {
    notify: (text: string) => { notices.push(text); },
    setStatus: (key: string, text: string | undefined) => { statuses.set(key, text); },
    confirm: async () => true,
    input: async () => answers.shift(),
    select: async (_title: string, options: string[]) => { const answer = answers.shift(); return answer === undefined ? undefined : options.find(option => option.includes(answer)); },
    custom: (factory: (tui: TUI, theme: unknown, keybindings: unknown, done: (value: unknown) => void) => Component) => new Promise(resolve => {
      const component = factory({ requestRender: () => {} } as unknown as TUI, plainTheme, undefined, resolve);
      component.handleInput?.(`\x1b[200~${answers.shift() ?? ""}\x1b[201~`);
      component.handleInput?.("\r");
    }),
  } as unknown as ExtensionUIContext;
  await session.bindExtensions({ mode: "tui", uiContext, onError: error => { errors.push(error.error); } });
  const stop = async () => {
    await session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
    session.dispose();
  };
  let stopped = false;
  const quit = async () => { if (!stopped) { stopped = true; await stop(); } };
  t.after(quit);
  if (!api) { throw new Error("extensions did not load"); }
  return { session, resourceLoader, model, pi: api, errors, notices, quit, status: (key: string) => statuses.get(key) };
}

export function inboxReadResult(session: AgentSession): string | undefined {
  const result = session.messages.findLast(message => message.role === "toolResult" && message.toolName === "inbox_read");
  return result?.role === "toolResult" ? result.content.map(part => part.type === "text" ? part.text : "").join("") : undefined;
}
