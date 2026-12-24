import { RoomEngine, type LiveMatch, type LiveStyle, type LobbySnapshot } from "../src/live/engine";
import { normalizeRoomCode, type ClientMsg } from "../src/live/protocol";
import { THEME_IDS, WikiClient, type ThemeId } from "../src/wiki/api";
import { buildMatch } from "../src/game/match";
import { buildGridMatch, gridPoolNeeded } from "../src/game/grid";
import { getMode, type ModeId } from "../src/game/levels";

export interface Env {
  ROOMS: DurableObjectNamespace;
  /** Comma-separated origins allowed to open a room socket, e.g. "https://you.github.io". */
  ALLOWED_ORIGINS?: string;
}

const MAX_MESSAGE_BYTES = 2048;
/** How long a lobby with nobody connected is kept. */
const SAVED_LOBBY_MS = 30 * 60_000;
const PLAYER_ID = /^[A-Za-z0-9-]{8,64}$/;

function originAllowed(request: Request, env: Env): boolean {
  const allowed = (env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!allowed.length) return true; // not configured: open (fine for local dev)
  const origin = request.headers.get("Origin");
  return origin !== null && allowed.includes(origin);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const m = url.pathname.match(/^\/room\/([A-Za-z0-9]+)$/);
    if (!m) return new Response("Wiki Race live server", { status: 200 });
    const code = normalizeRoomCode(m[1]);
    if (!code) return new Response("Bad room code", { status: 400 });
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected a WebSocket", { status: 426 });
    }
    if (!originAllowed(request, env)) return new Response("Origin not allowed", { status: 403 });
    // One Durable Object per room code: it holds the room's state and timers.
    const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
    return stub.fetch(new Request(request.url, request)); // code travels in the URL
  },
};

/** Fetch with a descriptive User-Agent, which Wikimedia asks for and rate-limits more kindly. */
const wikiFetch: typeof fetch = (input, init) =>
  fetch(input, {
    ...init,
    headers: { ...(init?.headers as Record<string, string>), "User-Agent": "WikiRace-live/0.1 (open-source game)" },
  });

async function buildLiveMatch(theme: string, modeId: string, style: LiveStyle): Promise<LiveMatch> {
  const mode = getMode(modeId);
  const client = new WikiClient({ fetchFn: wikiFetch });
  if (style === "grid") {
    const pool = await client.fetchPool(theme as ThemeId, Math.max(20, gridPoolNeeded(mode.id) + 5), mode.lookalikes);
    return buildGridMatch(theme as ThemeId, pool, Math.random, mode.id as ModeId);
  }
  const spare = mode.lookalikes ? 0 : 10;
  const pool = await client.fetchPool(theme as ThemeId, mode.feedSize + spare, mode.lookalikes);
  return buildMatch(theme as ThemeId, pool, Math.random, mode.id as ModeId);
}

export class Room {
  private engine: RoomEngine | null = null;
  private sockets = new Map<string, CFWebSocket>();

  constructor(private state: DurableObjectState, _env: Env) {}

  /**
   * A lobby whose players all dropped (someone left to send the invite in a messaging app)
   * is saved to storage, since an idle Durable Object is evicted and forgets its memory.
   */
  private async loadSaved(code: string): Promise<void> {
    if (this.engine) return;
    const saved = await this.state.storage.get<{ lobby: LobbySnapshot; at: number }>("lobby");
    if (!saved) return;
    await this.state.storage.delete("lobby");
    if (this.engine || Date.now() - saved.at > SAVED_LOBBY_MS) return;
    this.getEngine(code).restore(saved.lobby);
  }

  private getEngine(code: string): RoomEngine {
    return (this.engine ??= new RoomEngine(
      {
        now: () => Date.now(),
        setTimer: (fn, ms) => {
          const h = setTimeout(fn, ms);
          return () => clearTimeout(h);
        },
        send: (id, msg) => {
          try {
            this.sockets.get(id)?.send(JSON.stringify(msg));
          } catch {
            /* socket already closing */
          }
        },
        build: buildLiveMatch,
        themes: THEME_IDS,
      },
      code,
    ));
  }

  async fetch(request: Request): Promise<Response> {
    const code = normalizeRoomCode(new URL(request.url).pathname.split("/").pop() ?? "");
    if (!code) return new Response("Bad room code", { status: 400 });
    await this.loadSaved(code);
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    server.accept();

    let playerId: string | null = null;
    const engine = this.getEngine(code);

    const reject = (codeStr: string, message: string, closeCode = 1008) => {
      server.send(JSON.stringify({ t: "error", code: codeStr, message, now: Date.now() }));
      server.close(closeCode, codeStr);
    };

    server.addEventListener("message", (ev: MessageEvent) => {
      if (typeof ev.data !== "string" || ev.data.length > MAX_MESSAGE_BYTES) return;
      let msg: ClientMsg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (playerId === null) {
        if (msg.t !== "hello" || !PLAYER_ID.test(String(msg.playerId))) {
          return reject("bad_message", "Expected hello.");
        }
        // Register the socket first: connect() immediately sends the welcome and lobby.
        // A second tab or a reconnect replaces the older socket for this player.
        const id = msg.playerId;
        const old = this.sockets.get(id);
        this.sockets.set(id, server);
        const err = engine.connect(id, String(msg.nickname ?? ""), msg.create === true);
        if (err) {
          if (old) this.sockets.set(id, old);
          else this.sockets.delete(id);
          return reject(err.code, err.message);
        }
        playerId = id;
        if (old && old !== server) {
          try {
            old.close(1000, "replaced");
          } catch {
            /* ignore */
          }
        }
        return;
      }
      engine.handle(playerId, msg);
    });

    const onClose = (ev?: Event) => {
      if (playerId && this.sockets.get(playerId) === server) {
        this.sockets.delete(playerId);
        // The Leave button closes with the reason "leaving"; anything else is a dropped connection.
        const leaving = (ev as CloseEvent | undefined)?.reason === "leaving";
        engine.disconnect(playerId, leaving);
        if (this.sockets.size === 0) {
          const lobby = engine.snapshot();
          engine.dispose();
          this.engine = null;
          // Keep an unstarted lobby; a race with nobody in it is over.
          if (lobby) void this.state.storage.put("lobby", { lobby, at: Date.now() });
        }
      }
    };
    server.addEventListener("close", onClose);
    server.addEventListener("error", () => onClose());

    return new Response(null, { status: 101, webSocket: client } as ResponseInit);
  }
}
