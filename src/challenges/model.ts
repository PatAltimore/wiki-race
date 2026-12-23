import type { RoundResult } from "../game/match";

export interface PlayerRecord {
  uid: string;
  nickname: string;
  results: RoundResult[];
  total: number;
}

/**
 * Shape of a document in the Firestore "challenges" collection. It is deliberately
 * small (about 1 KB) so history, friends and stats are cheap to read. The match itself
 * (150 images) lives in the separate "matches" collection under the same code.
 */
export interface Challenge {
  code: string;
  theme: string;
  /** Difficulty mode id; missing on older challenges (normal). */
  mode?: string;
  challenger: PlayerRecord;
  opponent: PlayerRecord | null;
  /** Code of the challenge this one is a rematch of, if any. */
  rematchOf?: string;
  createdAt: number;
}

// No 0/O/1/I/L so codes can be read aloud and typed.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 6;

export function generateCode(random: () => number = Math.random): string {
  let out = "";
  for (let i = 0; i < CODE_LENGTH; i++) out += ALPHABET[Math.floor(random() * ALPHABET.length)];
  return out;
}

export function normalizeCode(input: string): string | null {
  const c = input.trim().toUpperCase();
  return new RegExp(`^[${ALPHABET}]{${CODE_LENGTH}}$`).test(c) ? c : null;
}

export function totalPoints(results: RoundResult[]): number {
  return results.reduce((s, r) => s + r.points, 0);
}

export function makePlayer(uid: string, nickname: string, results: RoundResult[]): PlayerRecord {
  return { uid, nickname, results, total: totalPoints(results) };
}

export type Outcome = "challenger" | "opponent" | "tie";

export interface Comparison {
  rows: { title: string; challenger: RoundResult; opponent: RoundResult; winner: Outcome }[];
  winner: Outcome;
}

export function compare(c: PlayerRecord, o: PlayerRecord): Comparison {
  const rows = c.results.map((cr, i) => {
    const or = o.results[i];
    const winner: Outcome =
      cr.points === or.points ? "tie" : cr.points > or.points ? "challenger" : "opponent";
    return { title: cr.title, challenger: cr, opponent: or, winner };
  });
  const winner: Outcome = c.total === o.total ? "tie" : c.total > o.total ? "challenger" : "opponent";
  return { rows, winner };
}

export function challengeLink(code: string, loc: Pick<Location, "origin" | "pathname"> = location): string {
  return `${loc.origin}${loc.pathname}#/c/${code}`;
}

const NICK_KEY = "wikirace.nickname";
export function loadNickname(): string {
  try {
    return localStorage.getItem(NICK_KEY) ?? "";
  } catch {
    return "";
  }
}
export function saveNickname(n: string): void {
  try {
    localStorage.setItem(NICK_KEY, n);
  } catch {
    /* session only */
  }
}
export function cleanNickname(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, 20);
}

export interface Inbox {
  /** Your challenges your friend has not played yet. */
  waitingOnThem: Challenge[];
  /** Challenges you opened but have not played. */
  waitingOnYou: Challenge[];
  finished: Challenge[];
}

/** Sort challenges into inbox sections, newest first. `opened` are ones you were sent. */
export function buildInbox(mine: Challenge[], opened: Challenge[], uid: string): Inbox {
  const byNew = (a: Challenge, b: Challenge) => b.createdAt - a.createdAt;
  const seen = new Set<string>();
  const uniq = mine.filter((c) => !seen.has(c.code) && seen.add(c.code));
  return {
    waitingOnThem: uniq.filter((c) => c.challenger.uid === uid && !c.opponent).sort(byNew),
    waitingOnYou: opened
      .filter((c) => !c.opponent && c.challenger.uid !== uid)
      .sort(byNew),
    finished: uniq.filter((c) => c.opponent).sort(byNew),
  };
}

const PENDING_KEY = "wikirace.pending";
/** Codes of challenges this device opened but has not played. */
export function loadPending(): string[] {
  try {
    const a = JSON.parse(localStorage.getItem(PENDING_KEY) ?? "[]");
    return Array.isArray(a) ? a.filter((x): x is string => typeof x === "string").slice(0, 10) : [];
  } catch {
    return [];
  }
}
export function savePending(codes: string[]): void {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify([...new Set(codes)].slice(0, 10)));
  } catch {
    /* session only */
  }
}
