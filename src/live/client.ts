import { roomSocketUrl } from "./config";
import type { ClientMsg, Wire } from "./protocol";

export type Status = "connecting" | "open" | "reconnecting" | "closed";

/** Errors after which reconnecting would not help. */
const FATAL = new Set(["not_found", "code_taken", "full", "in_progress"]);
const MAX_RECONNECTS = 6;

export interface LiveOptions {
  code: string;
  playerId: string;
  nickname: string;
  /** True only for the very first connection of the room's creator. */
  create: boolean;
  onMessage(m: Wire): void;
  onStatus(s: Status): void;
}

export class LiveClient {
  private ws: WebSocket | null = null;
  private manualClose = false;
  private fatal = false;
  private attempts = 0;
  private created = false;

  constructor(private o: LiveOptions) {}

  connect(): void {
    this.o.onStatus(this.attempts ? "reconnecting" : "connecting");
    const ws = new WebSocket(roomSocketUrl(this.o.code));
    this.ws = ws;
    ws.onopen = () => {
      this.attempts = 0;
      // Only the first connection may create the room; reconnects rejoin by player id.
      ws.send(
        JSON.stringify({
          t: "hello",
          playerId: this.o.playerId,
          nickname: this.o.nickname,
          create: this.o.create && !this.created,
        } satisfies ClientMsg),
      );
      this.created = true;
      this.o.onStatus("open");
    };
    ws.onmessage = (e) => {
      let m: Wire;
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      if (m.t === "error" && FATAL.has(m.code)) this.fatal = true;
      this.o.onMessage(m);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return; // an older socket
      if (this.manualClose || this.fatal || this.attempts >= MAX_RECONNECTS) {
        this.o.onStatus("closed");
        return;
      }
      this.attempts++;
      this.o.onStatus("reconnecting");
      setTimeout(() => !this.manualClose && this.connect(), Math.min(1000 * this.attempts, 5000));
    };
  }

  send(m: ClientMsg): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  close(): void {
    this.manualClose = true;
    this.ws?.close(1000, "leaving");
  }
}
