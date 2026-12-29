import assert from "node:assert/strict";
import { statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { test } from "node:test";
import { AccountFile, accountPath, apiKeyFrom, serverOrigin } from "../src/account.ts";
import { account, tempDir } from "./helpers.ts";

test("the address may be the MCP address, but must be encrypted", () => {
  assert.equal(serverOrigin("https://outline.example.com/mcp"), "https://outline.example.com");
  assert.equal(serverOrigin(" outline.example.com "), "https://outline.example.com");
  assert.equal(serverOrigin("http://localhost:3000"), "http://localhost:3000");
  assert.throws(() => serverOrigin("http://outline.example.com"), /https/);
  assert.throws(() => serverOrigin("https://me:pw@outline.example.com"), /username/);
  assert.throws(() => serverOrigin("ftp://outline.example.com"), /web address/);
});

test("an API key is the plain value or a command", () => {
  assert.equal(apiKeyFrom(" ol_api_abc "), "ol_api_abc");
  assert.equal(apiKeyFrom("!security find-generic-password -w"), "!security find-generic-password -w");
  for (const wrong of ["", "!", "! ", "${KEY}", "a b", "a\nb"]) { assert.throws(() => apiKeyFrom(wrong), /API key/, JSON.stringify(wrong)); }
});

test("each project has its own account, readable only by the user", t => {
  const agentDir = tempDir(t);
  const shop = new AccountFile(accountPath(agentDir, "/work/shop")), blog = new AccountFile(accountPath(agentDir, "/work/blog"));
  assert.equal(shop.load(), undefined);
  shop.save(account);
  assert.deepEqual(shop.load(), account);
  assert.equal(blog.load(), undefined);
  assert.equal(statSync(shop.path).mode & 0o777, 0o600);
  assert.equal(statSync(dirname(shop.path)).mode & 0o777, 0o700);
});

test("projects with the same name in different places are kept apart", () => {
  assert.notEqual(accountPath("/agent", "/a/shop"), accountPath("/agent", "/b/shop"));
});

test("an account can be forgotten once", t => {
  const file = new AccountFile(accountPath(tempDir(t), "/work/shop"));
  file.save(account);
  assert.equal(file.remove(), true);
  assert.equal(file.remove(), false);
  assert.equal(file.load(), undefined);
});

test("a damaged file is refused rather than guessed", t => {
  const file = new AccountFile(accountPath(tempDir(t), "/work/shop"));
  file.save(account);
  const [first] = account.collections;
  const damaged = [
    "{", "null", "{}",
    JSON.stringify({ ...account, collections: [] }),
    JSON.stringify({ ...account, collections: [{ ...first, access: "admin" }] }),
    JSON.stringify({ ...account, collections: [{ ...first, id: "" }] }),
    JSON.stringify({ ...account, notify: "yes" }),
  ];
  for (const text of damaged) {
    writeFileSync(file.path, text);
    assert.throws(() => file.load(), /\/outline setup/, text);
  }
});
