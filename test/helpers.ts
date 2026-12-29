import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { Account, CollectionAccess } from "../src/account.ts";
import type { Notification } from "../src/outline-server.ts";

export function nth<T>(list: ArrayLike<T> | undefined, index: number): T {
  const item = list?.[index];
  assert.ok(item !== undefined, `expected an item at index ${index}`);
  return item;
}

export function tempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "pi-outline-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

export async function until(condition: () => boolean, timeoutMs = 8_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) { throw new Error("timed out waiting for a condition"); }
    await sleep(10);
  }
}

export const specs: CollectionAccess = { id: "11111111-1111-4111-8111-111111111111", urlId: "specsSlug1", name: "Specs", access: "write" };
export const handbook: CollectionAccess = { id: "22222222-2222-4222-8222-222222222222", urlId: "handbookS2", name: "Handbook", access: "read" };

export const account: Account = {
  serverUrl: "https://outline.example.com",
  apiKey: "ol_api_secret",
  collections: [specs, handbook],
  notify: true,
};

export function notification(id: string, changes: Partial<Notification> = {}): Notification {
  return {
    id, event: "comments.mentioned", createdAt: "2026-12-29T10:00:00.000Z", actor: { id: "u1", name: "Ana" },
    document: { id: "d1", title: "Checkout spec", url: "https://outline.example.com/doc/checkout-spec-abc" },
    comment: { id: "c1", parentCommentId: null, text: "Is this still true?" },
    collectionId: specs.id, ...changes,
  };
}
