import type { InboxMessage, PushResult } from "@ranalubis/pi-inbox/contract";
import type { Account } from "./account.ts";
import { inboxMessage, WATCHED_EVENTS } from "./inbox-message.ts";
import { describeError, type NotificationSource } from "./outline-server.ts";

export const POLL_MS = 60_000;

export interface WatcherStatus {
  /** False until the first check has finished. */
  checked: boolean;
  problem: string | undefined;
}

export interface WatcherOptions {
  account: Account;
  source: NotificationSource;
  push(message: InboxMessage): PushResult;
  updated(): void;
}

/** Brings unread notifications into the inbox, which recognises repeats across restarts. */
export class NotificationWatcher {
  readonly #options: WatcherOptions;
  readonly #handled = new Set<string>();
  #status: WatcherStatus = { checked: false, problem: undefined };
  #timer: NodeJS.Timeout | undefined;
  #stopped = false;

  constructor(options: WatcherOptions) {
    this.#options = options;
  }

  start(): void {
    void this.#check();
  }

  stop(): void {
    this.#stopped = true;
    clearTimeout(this.#timer);
  }

  status(): WatcherStatus {
    return this.#status;
  }

  async #check(): Promise<void> {
    const problem = await this.#deliverUnread().then(() => undefined, describeError);
    if (this.#stopped) { return; }
    this.#status = { checked: true, problem };
    this.#options.updated();
    this.#timer = setTimeout(() => void this.#check(), POLL_MS);
  }

  async #deliverUnread(): Promise<void> {
    const { account, source, push } = this.#options;
    const unread = await source.unread(account.collections.map(({ id }) => id), [...WATCHED_EVENTS]);
    if (this.#stopped) { return; }
    for (const notification of unread.filter(({ id }) => !this.#handled.has(id))) {
      const result = push(inboxMessage(notification, account));
      if (result.status === "closed") { return; }
      if (result.status === "failed") { throw new Error(`The inbox could not store a notification: ${result.reason}`); }
      this.#handled.add(notification.id);
    }
  }
}
