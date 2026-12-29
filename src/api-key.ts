import { exec } from "node:child_process";
import { promisify } from "node:util";
import { isPlainKey } from "./account.ts";

const COMMAND_TIMEOUT_MS = 30_000;
const run = promisify(exec);

/** The header as pi's MCP client accepts it: a `!command` must print the whole value. The line break ends a comment in the command. */
export function authorizationHeader(apiKey: string): string {
  return apiKey.startsWith("!") ? `!printf 'Bearer %s' "$(${apiKey.slice(1)}\n)"` : `Bearer ${apiKey}`;
}

export async function resolvedKey(apiKey: string): Promise<string> {
  if (!apiKey.startsWith("!")) { return apiKey; }
  const output = await run(apiKey.slice(1), { timeout: COMMAND_TIMEOUT_MS }).then(({ stdout }) => stdout.trim(), () => "");
  if (!isPlainKey(output)) { throw new Error("The command for the API key failed or did not print a key."); }
  return output;
}
