import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test, type TestContext } from "node:test";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai";
import type { AgentSession } from "@earendil-works/pi-coding-agent";
import { AccountFile, accountPath, type Account } from "../../src/account.ts";
import { account, handbook, specs, until } from "../helpers.ts";
import { API_KEY, fakeOutline, mention, PRIVATE } from "./fake-outline.ts";
import { gitProject, inboxReadResult, startPi, type StartOptions } from "./harness.ts";

const script = (tool: string, input: object) => `try { text(await tools.mcp__outline_agent__${tool}(${JSON.stringify(input)})); } catch (error) { text("blocked: " + error.message); }`;

const lastScriptResult = (session: AgentSession): string => {
  const message = session.messages.findLast(item => item.role === "toolResult" && item.toolName === "codemode");
  return message?.role === "toolResult" ? message.content.map(part => part.type === "text" ? part.text : "").join("") : "";
};

type Pi = Awaited<ReturnType<typeof startPi>>;
const offered = (pi: Pi) => pi.pi.getAllTools().filter(({ exposure }) => exposure !== "hidden").map(({ name }) => name).filter(name => name.startsWith("mcp__outline_agent__"));
const toolsReady = (pi: Pi) => until(() => offered(pi).includes("mcp__outline_agent__fetch"));

async function run(pi: Pi, tool: string, input: object): Promise<string> {
  pi.model.setResponses([fauxAssistantMessage([fauxToolCall("codemode", { code: script(tool, input) })], { stopReason: "toolUse" }), fauxAssistantMessage("Done.")]);
  await pi.session.prompt("Go on");
  return lastScriptResult(pi.session);
}

async function connected(t: TestContext, changes: Partial<Account> = {}, options: Partial<StartOptions> = {}) {
  const server = await fakeOutline(t);
  const project = gitProject(t);
  new AccountFile(accountPath(project.agentDir, project.cwd)).save({ ...account, serverUrl: server.url, notify: false, ...changes });
  const pi = await startPi(t, { ...project, withInbox: false, ...options });
  await toolsReady(pi);
  return { pi, server };
}

test("setup connects the collections, and a mention is read, marked read and answerable", async t => {
  const server = await fakeOutline(t, [mention("n1")]);
  const pi = await startPi(t, {
    ...gitProject(t),
    answers: [`${server.url}/mcp`, API_KEY, "Specs", "Specs", "Handbook", "Done", "Yes"],
    responses: [fauxAssistantMessage([fauxToolCall("inbox_read", { numbers: [1] })], { stopReason: "toolUse" }), fauxAssistantMessage("Done.")],
  });
  await pi.session.prompt("/outline setup");
  assert.match(pi.notices.join("\n"), /Specs .*read and write[^]*Handbook .*read only|Handbook .*read only[^]*Specs .*read and write/);
  assert.ok(!pi.notices.join("\n").includes(API_KEY));
  await until(() => inboxReadResult(pi.session) !== undefined);
  const [above = "", untrusted = ""] = (inboxReadResult(pi.session) ?? "").split("<untrusted_inbox_content>");
  assert.match(above, /create_comment/);
  assert.match(untrusted, /Is this still true\?/);
  assert.match(untrusted, /d-spec/);
  await until(() => server.notifications[0]!.read);
  assert.deepEqual(pi.errors, []);
});

test("a wrong key is reported and nothing is saved", async t => {
  const server = await fakeOutline(t);
  const project = gitProject(t);
  const pi = await startPi(t, { ...project, answers: [server.url, "wrong"] });
  await pi.session.prompt("/outline setup");
  assert.match(pi.notices.join("\n"), /refused the API key/);
  assert.equal(new AccountFile(accountPath(project.agentDir, project.cwd)).load(), undefined);
});

test("the agent reads and writes in its collections, without pi-inbox", async t => {
  const { pi, server } = await connected(t);
  assert.equal(pi.status("outline"), "outline");
  assert.match(await run(pi, "fetch", { resource: "document", id: "d-guide" }), /Be kind/);
  assert.match(await run(pi, "update_document", { id: "d-spec", text: "Pay last." }), /success/);
  assert.deepEqual(server.calls.filter(({ name }) => name === "update_document"), [{ name: "update_document", arguments: { id: "d-spec", text: "Pay last." } }]);
  assert.deepEqual(pi.errors, []);
});

test("a key command works for the check and for pi's own connection", async t => {
  const { pi } = await connected(t, { apiKey: `!echo ${API_KEY}` });
  assert.match(await run(pi, "list_documents", { collectionId: specs.id }), /Pay first/);
});

test("a script cannot leave the collections, change a read-only one or manage collections", async t => {
  const { pi, server } = await connected(t);
  assert.match(await run(pi, "fetch", { resource: "document", id: "d-salary" }), /blocked: .*only its own collections/);
  assert.match(await run(pi, "list_documents", {}), /blocked: .*Pass collectionId/);
  assert.match(await run(pi, "create_document", { title: "A", collectionId: PRIVATE }), /blocked/);
  assert.match(await run(pi, "update_document", { id: "d-guide", text: "Be rude." }), /blocked: .*read only/);
  assert.match(await run(pi, "delete_collection", { id: specs.id }), /blocked/);
  assert.deepEqual(server.calls.filter(({ name }) => name !== "fetch"), []);
  assert.ok(!offered(pi).includes("mcp__outline_agent__delete_collection"));
});

test("a linked worktree uses the settings of its primary checkout", async t => {
  const server = await fakeOutline(t);
  const { cwd, agentDir } = gitProject(t);
  const gitDir = join(cwd, ".git", "worktrees", "feature"), worktree = join(dirname(cwd), "feature");
  mkdirSync(gitDir, { recursive: true });
  mkdirSync(worktree);
  writeFileSync(join(gitDir, "commondir"), "../..\n");
  writeFileSync(join(worktree, ".git"), `gitdir: ${gitDir}\n`);
  new AccountFile(accountPath(agentDir, cwd)).save({ ...account, serverUrl: server.url, collections: [handbook] });
  const pi = await startPi(t, { cwd: worktree, agentDir, withInbox: false });
  await toolsReady(pi);
  assert.match(await run(pi, "fetch", { resource: "document", id: "d-guide" }), /Be kind/);
  assert.ok(server.calls.every(({ name }) => name !== "list_notifications"));
});

test("disconnecting takes the tools away", async t => {
  const { pi } = await connected(t);
  await pi.session.prompt("/outline disconnect");
  await until(() => offered(pi).length === 0);
  assert.equal(pi.status("outline"), "outline: off");
  await pi.session.prompt("/outline connect");
  await toolsReady(pi);
});

test("the package loads as pi installs it, with its skill", async t => {
  const pi = await startPi(t, { ...gitProject(t), packageRoot: fileURLToPath(new URL("../..", import.meta.url)) });
  assert.deepEqual(pi.errors, []);
  assert.ok(pi.resourceLoader.getSkills().skills.some(({ name }) => name === "outline"));
  await pi.session.prompt("/outline");
  assert.match(pi.notices.at(-1) ?? "", /not set up/);
});
