import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

function checkoutRoot(start: string): string | undefined {
  for (let dir = start; ; dir = dirname(dir)) {
    if (existsSync(join(dir, ".git"))) { return dir; }
    if (dir === dirname(dir)) { return undefined; }
  }
}

/** Submodules also have a `.git` file, but only a linked worktree's git directory has `commondir`. */
function commonGitDir(checkout: string): string | undefined {
  const marker = join(checkout, ".git");
  if (!statSync(marker).isFile()) { return undefined; }
  const target = /^gitdir: (.+)$/m.exec(readFileSync(marker, "utf8"))?.[1];
  const gitDir = target && resolve(checkout, target);
  if (!gitDir || !existsSync(join(gitDir, "commondir"))) { return undefined; }
  return realpathSync.native(resolve(gitDir, readFileSync(join(gitDir, "commondir"), "utf8").trim()));
}

/** Linked worktrees share the settings of their primary checkout. */
export function findProjectRoot(cwd: string): string {
  const start = realpathSync.native(cwd);
  const checkout = checkoutRoot(start);
  const common = checkout && commonGitDir(checkout);
  if (common && basename(common) === ".git") { return dirname(common); }
  return checkout ?? start;
}
