import type { ChangedEvent, InboxMessage, PushResult } from "@ranalubis/pi-inbox/contract";
import type { Account, AccountFile } from "./account.ts";
import { CollectionGuard, isOutlineTool } from "./collection-guard.ts";
import { SOURCE } from "./inbox-message.ts";
import { NotificationWatcher, type WatcherOptions, type WatcherStatus } from "./notification-watcher.ts";
import { OutlineServer, type NotificationSource, type PlaceLookup } from "./outline-server.ts";

type Server = PlaceLookup & NotificationSource;
type Watcher = Pick<NotificationWatcher, "start" | "stop" | "status">;

export interface SessionHost {
  push(message: InboxMessage): PushResult;
  setStatus(text: string | undefined): void;
  error(text: string): void;
  /** Gives the agent the Outline tools, or takes them away when nothing is connected. */
  offerTools(account: Account | undefined): void;
}

export interface SessionOptions {
  openFile(projectRoot: string): AccountFile;
  host: SessionHost;
  openServer?: (account: Account) => Server;
  openWatcher?: (options: WatcherOptions) => Watcher;
}

interface Connection {
  account: Account;
  server: Server;
  guard: CollectionGuard;
  watcher: Watcher | undefined;
}

function statusLine({ checked, problem }: WatcherStatus): string {
  if (!checked) { return "outline: connecting"; }
  return problem ? `outline: ${problem}` : "outline";
}

/** Every session of the project may use the tools. Notifications arrive only where the inbox is. */
export class OutlineSession {
  readonly #options: Required<SessionOptions>;
  #file: AccountFile | undefined;
  #connection: Connection | undefined;
  #ownsInbox = false;

  constructor(options: SessionOptions) {
    this.#options = {
      openServer: account => new OutlineServer(account),
      openWatcher: watcherOptions => new NotificationWatcher(watcherOptions),
      ...options,
    };
  }

  get file(): AccountFile {
    if (!this.#file) { throw new Error("The session has not started."); }
    return this.#file;
  }

  get connected(): boolean { return this.#connection !== undefined; }
  get ownsInbox(): boolean { return this.#ownsInbox; }
  get notificationProblem(): string | undefined { return this.#connection?.watcher?.status().problem; }

  start(projectRoot: string): void {
    this.#file = this.#options.openFile(projectRoot);
    try {
      this.connect();
    } catch (error) {
      this.#options.host.error(error instanceof Error ? error.message : String(error));
      this.showStatus();
    }
  }

  stop(): void {
    this.#close();
    this.#ownsInbox = false;
    this.#file = undefined;
    this.showStatus();
  }

  inboxReady(): void {
    this.#ownsInbox = true;
    this.#watch();
    this.showStatus();
  }

  inboxClosed(): void {
    this.#ownsInbox = false;
    this.#unwatch();
    this.showStatus();
  }

  async changed(event: ChangedEvent): Promise<void> {
    if (event.source !== SOURCE || !this.#connection) { return; }
    try {
      await this.#connection.server.setRead(event.id, event.state !== "unread");
      event.ack();
    } catch {
      // The inbox repeats the event until it is acknowledged.
    }
  }

  async refusal(toolName: string, input: Record<string, unknown>): Promise<string | undefined> {
    if (!isOutlineTool(toolName)) { return undefined; }
    return this.#connection ? this.#connection.guard.refusal(toolName, input) : "Outline is not connected in this session.";
  }

  connect(): boolean {
    const account = this.file.load();
    this.#close();
    if (account) { this.#open(account); }
    this.showStatus();
    return account !== undefined;
  }

  disconnect(): boolean {
    const wasConnected = this.#close();
    this.showStatus();
    return wasConnected;
  }

  use(account: Account): void {
    this.file.save(account);
    this.connect();
  }

  showStatus(): void {
    this.#options.host.setStatus(this.#statusText());
  }

  #statusText(): string | undefined {
    if (this.#connection) {
      const { watcher } = this.#connection;
      return watcher ? statusLine(watcher.status()) : "outline";
    }
    return this.#hasAccount() ? "outline: off" : undefined;
  }

  #hasAccount(): boolean {
    try {
      return this.#file?.load() !== undefined;
    } catch {
      return true;
    }
  }

  #open(account: Account): void {
    const server = this.#options.openServer(account);
    this.#connection = { account, server, guard: new CollectionGuard(account.collections, server), watcher: undefined };
    this.#options.host.offerTools(account);
    this.#watch();
  }

  #close(): boolean {
    if (!this.#connection) { return false; }
    this.#unwatch();
    this.#connection = undefined;
    this.#options.host.offerTools(undefined);
    return true;
  }

  #watch(): void {
    this.#unwatch();
    const connection = this.#connection;
    if (!connection?.account.notify || !this.#ownsInbox) { return; }
    const { account, server } = connection;
    const watcher = this.#options.openWatcher({
      account,
      source: server,
      push: message => this.#options.host.push(message),
      updated: () => { if (connection.watcher === watcher) { this.showStatus(); } },
    });
    connection.watcher = watcher;
    watcher.start();
  }

  #unwatch(): void {
    if (!this.#connection) { return; }
    this.#connection.watcher?.stop();
    this.#connection.watcher = undefined;
  }
}
