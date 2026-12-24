import { GRID_MAX_MISSES, ROUND_LIMIT_MS, WRONG_PENALTY_MS, scoreForGrid, scoreForRound } from "../game/scoring";
import type { Match } from "../game/match";
import type { GridMatch } from "../game/grid";
import type { Candidate } from "../wiki/types";
import { previewMsFor } from "../game/preview";
import { MODE_IDS, getMode } from "../game/levels";
import {
  MAX_PLAYERS,
  MIN_PLAYERS,
  type ClientMsg,
  type ErrorCode,
  type PlayerInfo,
  type ProgressEntry,
  type ServerMsg,
  type Wire,
} from "./protocol";

/** Pause after "prepare" so every client can start from the same moment. */
/** Between "go" being announced and the clock starting: the clients' 3-2-1 countdown. */
export const GO_DELAY_MS = 3000;
/** A lobby player who drops (say, to open a messaging app) keeps their seat this long. */
export const AWAY_MS = 5 * 60_000;
/** Start anyway if someone's images are slow to load. */
export const PREPARE_TIMEOUT_MS = 8000;
/** Scoreboard time between rounds. */
export const BETWEEN_MS = 7000;

/** Scroll style shares one feed for the whole race; Grid style has a fresh board each round. */
export type LiveStyle = "scroll" | "grid";
export type LiveMatch = Match | GridMatch;

export interface EngineDeps {
  now(): number;
  /** Schedule fn; the returned function cancels it. */
  setTimer(fn: () => void, ms: number): () => void;
  send(playerId: string, msg: Wire): void;
  build(theme: string, mode: string, style: LiveStyle): Promise<LiveMatch>;
  themes: readonly string[];
}

interface Player {
  id: string;
  nickname: string;
  connected: boolean;
  total: number;
  wrong: number;
  penaltyMs: number;
  foundMs: number | null;
  out: boolean;
  tapped: Set<number>;
  /** Asked for the hint this round: costs 25% of the round's points. */
  hinted: boolean;
}

type Phase = "lobby" | "building" | "prepare" | "running" | "between" | "final";

export interface LobbySnapshot {
  hostId: string;
  players: { id: string; nickname: string }[];
}

export interface EngineError {
  code: ErrorCode;
  message: string;
}

const cleanName = (s: unknown): string =>
  (typeof s === "string" ? s : "").replace(/\s+/g, " ").trim().slice(0, 20) || "Player";

/**
 * One live room. The server is the only place that knows which image is the target:
 * clients get thumbnails and a title, tap an index, and are told right or wrong.
 * All times are measured with deps.now() on the server.
 */
export class RoomEngine {
  private players = new Map<string, Player>();
  private hostId: string | null = null;
  private phase: Phase = "lobby";
  private theme = "";
  private mode = "normal";
  private style: LiveStyle = "scroll";
  private match: LiveMatch | null = null;
  private index = 0;
  private ready = new Set<string>();
  private goAt = 0;
  private nextAt = 0;
  private cancelTimers: (() => void)[] = [];
  private lastPrepare: Extract<ServerMsg, { t: "prepare" }> | null = null;
  private lastGo: Extract<ServerMsg, { t: "go" }> | null = null;
  private lastRoundEnd: Extract<ServerMsg, { t: "round_end" }> | null = null;
  private disposed = false;

  constructor(private deps: EngineDeps, private code: string) {}

  get initialized(): boolean {
    return this.hostId !== null;
  }

  // ---- connections ----

  /** Register a connection. Returns an error (the caller should reject it) or null. */
  connect(id: string, nickname: string, create: boolean): EngineError | null {
    const existing = this.players.get(id);
    if (!this.initialized) {
      if (!create) return { code: "not_found", message: "No room with that code." };
      this.hostId = id;
    } else if (create && !existing) {
      return { code: "code_taken", message: "That room code is taken." };
    }

    if (existing) {
      existing.connected = true;
    } else {
      if (this.phase !== "lobby" && this.phase !== "final") {
        return { code: "in_progress", message: "That race has already started." };
      }
      if (this.players.size >= MAX_PLAYERS) return { code: "full", message: "The room is full." };
      this.players.set(id, this.newPlayer(id, cleanName(nickname)));
    }
    this.out(id, { t: "welcome", you: id, code: this.code });
    if (this.phase === "lobby" || this.phase === "final") this.broadcastLobbyOrFinal();
    else this.sync(id);
    return null;
  }

  /**
   * `leaving` is a deliberate exit (the Leave button): the seat goes at once. Otherwise
   * the connection just dropped, so in the lobby the player stays, marked away, for AWAY_MS.
   */
  disconnect(id: string, leaving = false): void {
    const p = this.players.get(id);
    if (!p || this.disposed) return;
    p.connected = false;
    if (this.phase === "final" || (this.phase === "lobby" && leaving)) this.players.delete(id);
    else if (this.phase === "lobby") {
      this.deps.setTimer(() => {
        const q = this.players.get(id);
        if (!q || q.connected || this.phase !== "lobby" || this.disposed) return;
        this.players.delete(id);
        this.afterLobbyRemoval(id);
      }, AWAY_MS);
    }
    if (this.hostId === id) this.hostId = this.firstConnected() ?? id;
    if (this.phase === "lobby" || this.phase === "final") {
      if (this.connectedIds().length) this.broadcastLobbyOrFinal();
    } else if (this.phase === "prepare") this.maybeGo();
    else if (this.phase === "running") this.maybeEndRound();
  }

  /** After an away player times out: pick a host if needed, free the code if the room is empty. */
  private afterLobbyRemoval(id: string): void {
    if (!this.players.size) {
      this.hostId = null; // nobody left: the code can be used for a new room
      return;
    }
    if (this.hostId === id) this.hostId = this.firstConnected() ?? [...this.players.keys()][0];
    this.broadcastLobbyOrFinal();
  }

  /** The lobby as it stands, to keep while nobody is connected. Null once a race has begun. */
  snapshot(): LobbySnapshot | null {
    if (this.phase !== "lobby" || !this.hostId || !this.players.size) return null;
    return {
      hostId: this.hostId,
      players: [...this.players.values()].map((p) => ({ id: p.id, nickname: p.nickname })),
    };
  }

  /** Bring back a saved lobby: everyone starts away, and reclaims their seat on reconnecting. */
  restore(s: LobbySnapshot): void {
    if (this.initialized) return;
    for (const p of s.players) {
      const player = this.newPlayer(p.id, p.nickname);
      player.connected = false;
      this.players.set(p.id, player);
      this.deps.setTimer(() => {
        const q = this.players.get(p.id);
        if (!q || q.connected || this.phase !== "lobby" || this.disposed) return;
        this.players.delete(p.id);
        this.afterLobbyRemoval(p.id);
      }, AWAY_MS);
    }
    this.hostId = this.players.has(s.hostId) ? s.hostId : (s.players[0]?.id ?? null);
  }

  dispose(): void {
    this.disposed = true;
    this.clearTimers();
  }

  // ---- messages from clients ----

  handle(id: string, msg: ClientMsg): void {
    if (this.disposed || !this.players.has(id)) return;
    switch (msg.t) {
      case "start":
        return this.onStart(id, msg.theme, msg.mode ?? "normal", msg.style ?? "scroll");
      case "ready":
        if (this.phase === "prepare") {
          this.ready.add(id);
          this.maybeGo();
        }
        return;
      case "tap":
        return this.onTap(id, msg.index);
      case "hint":
        return this.onHint(id);
      case "again":
        return this.onAgain(id);
      default:
        return this.fail(id, "bad_message", "Unknown message.");
    }
  }

  // ---- lobby ----

  private onStart(id: string, theme: string, mode: string, style: string = "scroll"): void {
    if (id !== this.hostId) return this.fail(id, "not_host", "Only the host can start.");
    if (this.phase !== "lobby") return;
    if (!this.deps.themes.includes(theme)) return this.fail(id, "bad_theme", "Unknown theme.");
    if (!MODE_IDS.includes(mode)) return this.fail(id, "bad_mode", "Unknown difficulty.");
    if (style !== "scroll" && style !== "grid") return this.fail(id, "bad_style", "Unknown play style.");
    if (getMode(mode).lookalikes && theme === "chaos") {
      return this.fail(id, "bad_mode", "Lookalikes isn't available for Chaos.");
    }
    if (this.connectedIds().length < MIN_PLAYERS) {
      return this.fail(id, "too_few", `Need at least ${MIN_PLAYERS} players.`);
    }
    this.theme = theme;
    this.mode = mode;
    this.style = style;
    this.phase = "building";
    this.broadcast({ t: "building", theme, mode, style });
    this.deps
      .build(theme, mode, style)
      .then((match) => {
        if (this.disposed || this.phase !== "building") return;
        this.match = match;
        for (const p of this.players.values()) p.total = 0;
        this.startRound(0);
      })
      .catch((err) => {
        if (this.disposed) return;
        this.phase = "lobby";
        this.broadcastLobbyOrFinal();
        const message = `Couldn't build the match: ${err instanceof Error ? err.message : String(err)}`;
        this.out(this.hostId!, { t: "error", code: "build_failed", message });
      });
  }

  private onAgain(id: string): void {
    if (id !== this.hostId) return this.fail(id, "not_host", "Only the host can do that.");
    if (this.phase !== "final") return;
    for (const [pid, p] of this.players) if (!p.connected) this.players.delete(pid);
    for (const p of this.players.values()) p.total = 0;
    this.match = null;
    this.phase = "lobby";
    // Same category and difficulty with the same people: straight into the next race.
    // With too few players left, go back to the lobby instead.
    if (this.theme && this.connectedIds().length >= MIN_PLAYERS) return this.onStart(id, this.theme, this.mode, this.style);
    this.broadcastLobbyOrFinal();
  }

  // ---- rounds ----

  private startRound(i: number): void {
    const match = this.match!;
    this.index = i;
    this.phase = "prepare";
    this.ready = new Set();
    for (const p of this.players.values()) {
      p.wrong = 0;
      p.penaltyMs = 0;
      p.foundMs = null;
      p.out = false;
      p.tapped = new Set();
      p.hinted = false;
    }
    const roundFeed = this.roundFeed(i);
    const target = roundFeed[match.rounds[i].targetIndex];
    this.lastPrepare = {
      t: "prepare",
      index: i,
      total: match.rounds.length,
      target: { title: target.title, hasHint: !!target.description },
      feed: roundFeed.map((c) => c.thumbUrl),
      ...(this.style === "grid" ? { dims: roundFeed.map((c): [number, number] => [c.width, c.height]) } : {}),
      done: this.doneIndices(i),
      limitMs: ROUND_LIMIT_MS,
      theme: this.theme,
      mode: this.mode,
      columns: getMode(this.mode).columns,
      style: this.style,
    };
    this.lastGo = null;
    this.broadcast(this.lastPrepare);
    this.clearTimers();
    this.cancelTimers.push(this.deps.setTimer(() => this.go(), PREPARE_TIMEOUT_MS));
    this.maybeGo();
  }

  private maybeGo(): void {
    if (this.phase !== "prepare") return;
    const ids = this.connectedIds();
    if (ids.every((id) => this.ready.has(id))) this.go();
  }

  private go(): void {
    if (this.phase !== "prepare") return;
    this.clearTimers();
    this.phase = "running";
    // Round 1 starts with the image preview; the 3-2-1 countdown comes right after it.
    // Grid style has no scroll to preview: everything is on one screen.
    const previewMs = this.index === 0 && this.style === "scroll" ? previewMsFor(this.match!.feed.length) : 0;
    const delay = previewMs + GO_DELAY_MS;
    this.goAt = this.deps.now() + delay;
    this.lastGo = { t: "go", index: this.index, startAt: this.goAt, limitMs: ROUND_LIMIT_MS, previewMs };
    this.broadcast(this.lastGo);
    this.cancelTimers.push(this.deps.setTimer(() => this.endRound(), delay + ROUND_LIMIT_MS));
    this.maybeEndRound(); // nobody connected, say
  }

  private onTap(id: string, card: unknown): void {
    if (this.phase !== "running") return;
    const p = this.players.get(id)!;
    const match = this.match!;
    const targetIndex = match.rounds[this.index].targetIndex;
    if (!Number.isInteger(card) || (card as number) < 0 || (card as number) >= this.roundFeed(this.index).length) return;
    const idx = card as number;
    if (this.doneIndices(this.index).includes(idx)) return; // an earlier answer: no penalty, no effect
    const now = this.deps.now();
    if (now < this.goAt || p.foundMs !== null || p.out || p.tapped.has(idx)) return;

    const elapsed = now - this.goAt + p.penaltyMs;
    if (elapsed >= ROUND_LIMIT_MS) {
      p.out = true;
      this.broadcastProgress();
      this.maybeEndRound();
      return;
    }
    p.tapped.add(idx);
    if (idx === targetIndex) {
      p.foundMs = elapsed;
      this.out(id, { t: "tapped", index: this.index, card: idx, correct: true, penaltyMs: p.penaltyMs, foundMs: elapsed });
    } else {
      p.wrong++;
      // Scroll style costs seconds; Grid style costs points (see scoreForGrid) and four misses end the round.
      if (this.style === "grid") p.out = p.wrong >= GRID_MAX_MISSES;
      else p.penaltyMs += WRONG_PENALTY_MS;
      this.out(id, { t: "tapped", index: this.index, card: idx, correct: false, penaltyMs: p.penaltyMs, foundMs: null, out: p.out || undefined });
    }
    this.broadcastProgress();
    this.maybeEndRound();
  }

  /** The hint is only sent on request, so asking for it can be charged for. */
  private onHint(id: string): void {
    const p = this.players.get(id)!;
    if (this.phase !== "running" || p.foundMs !== null || p.out) return;
    const target = this.roundFeed(this.index)[this.match!.rounds[this.index].targetIndex];
    if (!target.description) return;
    p.hinted = true;
    this.out(id, { t: "hint", index: this.index, text: target.description });
  }

  private maybeEndRound(): void {
    if (this.phase !== "running") return;
    const done = [...this.players.values()]
      .filter((p) => p.connected)
      .every((p) => p.foundMs !== null || p.out);
    if (done) this.endRound();
  }

  private endRound(): void {
    if (this.phase !== "running") return;
    this.clearTimers();
    const match = this.match!;
    const targetIndex = match.rounds[this.index].targetIndex;
    const target = this.roundFeed(this.index)[targetIndex];
    const results = [...this.players.values()].map((p) => {
      const found = p.foundMs !== null;
      const points = !found ? 0 : this.style === "grid" ? scoreForGrid(p.wrong, p.hinted, p.foundMs!) : scoreForRound(p.foundMs!, p.hinted);
      p.total += points;
      return { id: p.id, found, timeMs: p.foundMs ?? ROUND_LIMIT_MS, points, hinted: p.hinted, wrong: p.wrong };
    });
    this.phase = "between";
    this.nextAt = this.deps.now() + BETWEEN_MS;
    this.lastRoundEnd = {
      t: "round_end",
      index: this.index,
      total: match.rounds.length,
      targetIndex,
      target: { title: target.title, description: target.description, fileName: target.fileName },
      results,
      players: this.infos(),
      nextInMs: BETWEEN_MS,
    };
    this.broadcast(this.lastRoundEnd);
    this.cancelTimers.push(
      this.deps.setTimer(() => {
        if (this.index + 1 < match.rounds.length) this.startRound(this.index + 1);
        else this.finish();
      }, BETWEEN_MS),
    );
  }

  private finish(): void {
    this.phase = "final";
    this.broadcastLobbyOrFinal();
  }

  // ---- output ----

  /** A player who reconnects after asking for the hint gets it again. */
  private resendHint(id: string): void {
    if (!this.players.get(id)?.hinted) return;
    const target = this.roundFeed(this.index)[this.match!.rounds[this.index].targetIndex];
    this.out(id, { t: "hint", index: this.index, text: target.description });
  }

  private sync(id: string): void {
    switch (this.phase) {
      case "building":
        return this.out(id, { t: "building", theme: this.theme, mode: this.mode, style: this.style });
      case "prepare":
        if (this.lastPrepare) this.out(id, this.lastPrepare);
        return;
      case "running":
        if (this.lastPrepare) this.out(id, this.lastPrepare);
        if (this.lastGo) this.out(id, this.lastGo);
        this.resendHint(id);
        return this.out(id, { t: "progress", index: this.index, players: this.progress() });
      case "between":
        if (this.lastRoundEnd) {
          this.out(id, { ...this.lastRoundEnd, players: this.infos(), nextInMs: Math.max(0, this.nextAt - this.deps.now()) });
        }
        return;
      default:
        return this.broadcastLobbyOrFinal();
    }
  }

  private broadcastLobbyOrFinal(): void {
    const players = this.infos();
    this.broadcast(
      this.phase === "final"
        ? {
            t: "final",
            players,
            feed: (this.match?.feed ?? []).map((c) => ({ title: c.title, fileName: c.fileName })),
          }
        : { t: "lobby", players },
    );
  }

  private broadcastProgress(): void {
    this.broadcast({ t: "progress", index: this.index, players: this.progress() });
  }

  private progress(): ProgressEntry[] {
    return [...this.players.values()].map((p) => ({
      id: p.id,
      wrong: p.wrong,
      foundMs: p.foundMs,
      out: p.out,
    }));
  }

  private infos(): PlayerInfo[] {
    return [...this.players.values()].map((p) => ({
      id: p.id,
      nickname: p.nickname,
      connected: p.connected,
      host: p.id === this.hostId,
      total: p.total,
    }));
  }

  /** The pictures on screen in this round: the shared feed, or this round's own board. */
  private roundFeed(round: number): Candidate[] {
    const r = this.match!.rounds[round] as { options?: Candidate[] };
    return r.options ?? this.match!.feed;
  }

  private doneIndices(round: number): number[] {
    if (this.style === "grid") return []; // every round has a new board, so nothing is greyed out
    return this.match ? this.match.rounds.slice(0, round).map((r) => r.targetIndex) : [];
  }

  private fail(id: string, code: ErrorCode, message: string): void {
    this.out(id, { t: "error", code, message });
  }

  private out(id: string, msg: ServerMsg): void {
    this.deps.send(id, { ...msg, now: this.deps.now() });
  }

  private broadcast(msg: ServerMsg): void {
    for (const id of this.connectedIds()) this.out(id, msg);
  }

  private connectedIds(): string[] {
    return [...this.players.values()].filter((p) => p.connected).map((p) => p.id);
  }

  private firstConnected(): string | undefined {
    return this.connectedIds()[0];
  }

  private newPlayer(id: string, nickname: string): Player {
    return { id, nickname, connected: true, total: 0, wrong: 0, penaltyMs: 0, foundMs: null, out: false, tapped: new Set(), hinted: false };
  }

  private clearTimers(): void {
    for (const c of this.cancelTimers) c();
    this.cancelTimers = [];
  }
}

export { previewMsFor };
