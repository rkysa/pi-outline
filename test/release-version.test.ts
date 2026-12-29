import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../scripts/release-version.ts", import.meta.url));
const run = (tag: string) => spawnSync(process.execPath, ["--experimental-strip-types", script, tag], { encoding: "utf8" });

test("a release tag becomes the npm version", () => {
  for (const version of ["0.5.0", "1.20.3", "9007199254740991.0.0", "1.0.0-beta.1", "1.0.0-rc-1.0a"]) {
    const result = run(`v${version}`);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), version);
  }
});

test("a tag that is not a version is refused", () => {
  for (const tag of ["", "0.5.0", "v1.2", "v01.2.3", "v1.2.3-01", "v1.2.3-", "v1.2.3+build", "patch", "v1.2.3 --tag x", "v1.2.3\nv1.2.4", "v9007199254740992.0.0", "v1.9007199254740992.0", "v1.0.9007199254740992"]) {
    const result = run(tag);
    assert.equal(result.status, 1, `accepted ${JSON.stringify(tag)}`);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /^::error::Release tag /);
  }
});
