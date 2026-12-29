import type { EventBus } from "@earendil-works/pi-coding-agent";
import type { InboxMessage, PushRequest, PushResult, ReadyEvent } from "@ranalubis/pi-inbox/contract";

const NOTE_FEATURE = "note";

function withNoteInBody({ note, ...message }: InboxMessage): InboxMessage {
  return note ? { ...message, body: `${message.body}\n\n${note}` } : message;
}

/** Hands messages to pi-inbox. Versions before 0.2.0 drop a note, so for those it goes into the body. */
export class InboxLink {
  readonly #events: Pick<EventBus, "emit">;
  #supportsNote = false;

  constructor(events: Pick<EventBus, "emit">) {
    this.#events = events;
  }

  ready({ features }: ReadyEvent): void {
    this.#supportsNote = features?.includes(NOTE_FEATURE) ?? false;
  }

  push(message: InboxMessage): PushResult {
    let result: PushResult = { status: "closed" };
    const request: PushRequest = {
      message: this.#supportsNote ? message : withNoteInBody(message),
      ack: answer => { result = answer; },
    };
    this.#events.emit("inbox:push", request);
    return result;
  }
}
