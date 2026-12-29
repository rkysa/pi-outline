import assert from "node:assert/strict";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { findProjectRoot } from "../src/project.ts";
import { tempDir } from "./helpers.ts";

function checkout(t: TestContext) {
  const base = realpathSync(tempDir(t));
  const root = join(base, "shop");
  mkdirSync(join(root, ".git"), { recursive: true });
  mkdirSync(join(root, "src", "deep"), { recursive: true });
  return { base, root };
}

test("a folder inside a checkout belongs to the checkout", t => {
  const { root } = checkout(t);
  assert.equal(findProjectRoot(join(root, "src", "deep")), root);
});

test("a folder outside git is its own project", t => {
  const base = realpathSync(tempDir(t));
  assert.equal(findProjectRoot(base), base);
});

test("a linked worktree belongs to its primary checkout", t => {
  const { base, root } = checkout(t);
  const gitDir = join(root, ".git", "worktrees", "feature"), worktree = join(base, "elsewhere", "feature");
  mkdirSync(gitDir, { recursive: true });
  mkdirSync(worktree, { recursive: true });
  writeFileSync(join(gitDir, "commondir"), "../..\n");
  writeFileSync(join(worktree, ".git"), `gitdir: ${gitDir}\n`);
  assert.equal(findProjectRoot(worktree), root);
});

test("a submodule is its own project", t => {
  const { root } = checkout(t);
  const module = join(root, "vendor", "lib");
  mkdirSync(module, { recursive: true });
  mkdirSync(join(root, ".git", "modules", "lib"), { recursive: true });
  writeFileSync(join(module, ".git"), "gitdir: ../../.git/modules/lib\n");
  assert.equal(findProjectRoot(module), module);
});

test("a worktree of a bare repository is its own project", t => {
  const base = realpathSync(tempDir(t));
  const gitDir = join(base, "shop.git", "worktrees", "main"), worktree = join(base, "main");
  mkdirSync(gitDir, { recursive: true });
  mkdirSync(worktree);
  writeFileSync(join(gitDir, "commondir"), "../..\n");
  writeFileSync(join(worktree, ".git"), `gitdir: ${gitDir}\n`);
  assert.equal(findProjectRoot(worktree), worktree);
});
