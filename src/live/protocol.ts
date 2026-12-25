/** Messages between the browser and the live room server (JSON over WebSocket). */

export const MAX_PLAYERS = 6;
export const MIN_PLAYERS = 2;

export interface PlayerInfo {
  id: string;
  nickname: string;
  connected: boolean;
  host: boolean;
  total: number;
}

export type ClientMsg =
  | { t: "hello"; playerId: string; nickname: string; create?: boolean }
  | { t: "start"; theme: string; mode?: string; style?: "scroll" | "grid" }
  | { t: "ready" }
  | { t: "tap"; index: number }
  | { t: "hint" }
  /** Host, after a race: everyone goes back to the lobby together. */
  | { t: "again" };

export interface ProgressEntry {
  id: string;
  wrong: number;
  /** Time you needed (ms, penalties included), or null while still searching. */
  foundMs: number | null;
  /** Ran out of time. */
  out: boolean;
}

export interface RoundPlayerResult {
  id: string;
  found: boolean;
  timeMs: number;
  points: number;
  /** Used the hint, so the points are 25% lower. */
  hinted?: boolean;
  /** Wrong taps this round (Grid style takes 25% off per miss). */
  wrong?: number;
}

export type ErrorCode =
  | "not_found"
  | "code_taken"
  | "full"
  | "in_progress"
  | "not_host"
  | "too_few"
  | "bad_theme"
  | "bad_mode"
  | "bad_style"
  | "build_failed"
  | "bad_message";

/** What the server knows how to say. Every message is also stamped with `now` (server ms). */
export type ServerMsg =
  | { t: "welcome"; you: string; code: string }
  | { t: "lobby"; players: PlayerInfo[] }
  | { t: "building"; theme: string; mode: string; style?: "scroll" | "grid" }
  | {
      t: "prepare";
      index: number;
      total: number;
      /** The hint text is not sent here: ask for it with "hint", which costs 25% of the round. */
      target: { title: string; hasHint: boolean };
      /** Thumbnail URLs only: the server never says which one is the target until the round ends. */
      feed: string[];
      /** Grid style only: [width, height] of each picture, so the board can be laid out as a collage. */
      dims?: [number, number][];
      /** Feed indices that were the answer in earlier rounds (greyed out, not tappable). */
      done: number[];
      limitMs: number;
      /** Difficulty mode id and thumbnails per row. */
      theme: string;
      mode: string;
      columns: number;
      /** Grid style: `feed` is this round's board and there is no preview. Missing means scroll. */
      style?: "scroll" | "grid";
    }
  | { t: "hint"; index: number; text: string }
  | {
      t: "go";
      index: number;
      startAt: number;
      limitMs: number;
      /** Round 1 only: scroll through every image for this long, then the 3-2-1 countdown. */
      previewMs?: number;
    }
  | { t: "progress"; index: number; players: ProgressEntry[] }
  | {
      t: "tapped";
      index: number;
      card: number;
      correct: boolean;
      penaltyMs: number;
      foundMs: number | null;
      /** Grid style: that was your fourth miss, so you're out for the round. */
      out?: boolean;
    }
  | {
      t: "round_end";
      index: number;
      total: number;
      targetIndex: number;
      /** Only this round's answer is revealed. */
      target: { title: string; description: string; fileName: string };
      results: RoundPlayerResult[];
      players: PlayerInfo[];
      nextInMs: number;
    }
  | {
      t: "final";
      players: PlayerInfo[];
      /** Now that the race is over: every image, for attribution links. */
      feed: { title: string; fileName: string; thumbUrl?: string }[];
    }
  | { t: "error"; code: ErrorCode; message: string };

export type Wire = ServerMsg & { now: number };

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export function generateRoomCode(random: () => number = Math.random): string {
  let s = "";
  for (let i = 0; i < 6; i++) s += CODE_ALPHABET[Math.floor(random() * CODE_ALPHABET.length)];
  return s;
}
export function normalizeRoomCode(input: string): string | null {
  const c = input.trim().toUpperCase();
  return new RegExp(`^[${CODE_ALPHABET}]{6}$`).test(c) ? c : null;
}
