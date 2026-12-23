import { getBackend } from "../firebase/client";
import { generateCode, makePlayer, type Challenge } from "./model";
import type { Match, RoundResult } from "../game/match";

let cache: { at: number; value: { challenges: Challenge[]; uid: string } } | undefined;
const CACHE_MS = 30_000;
/** Inbox, friends and stats share one read; drop it after any write. */
export function invalidateCache(): void {
  cache = undefined;
}

/** Create a challenge doc with a fresh short code. Retries on the rare code collision. */
export async function createChallenge(
  match: Match,
  nickname: string,
  results: RoundResult[],
  rematchOf?: string,
): Promise<Challenge> {
  const { db, fs, uid } = await getBackend();
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateCode();
    const ref = fs.doc(db, "challenges", code);
    const challenge: Challenge = {
      code,
      theme: match.theme,
      mode: match.mode ?? "normal",
      challenger: makePlayer(uid, nickname, results),
      opponent: null,
      createdAt: Date.now(),
      ...(rematchOf ? { rematchOf } : {}),
    };
    const created = await fs.runTransaction(db, async (tx) => {
      if ((await tx.get(ref)).exists()) return false;
      tx.set(ref, challenge);
      tx.set(fs.doc(db, "matches", code), { code, ...match });
      return true;
    });
    if (created) {
      invalidateCache();
      return challenge;
    }
  }
  throw new Error("Could not allocate a challenge code. Please try again.");
}

/** The images and targets for a challenge. Only needed by the player about to play it. */
export async function loadMatch(code: string): Promise<Match> {
  const { db, fs } = await getBackend();
  const snap = await fs.getDoc(fs.doc(db, "matches", code));
  if (!snap.exists()) throw new Error("This challenge's match data is missing.");
  const data = snap.data() as Match;
  // Challenges made before the shared-feed change stored a separate feed per round.
  if (!Array.isArray(data.feed)) {
    throw new Error("This challenge was made with an older version of the game and can't be played.");
  }
  return { theme: data.theme, mode: data.mode, feed: data.feed, rounds: data.rounds };
}

export async function loadChallenge(code: string): Promise<{ challenge: Challenge | null; uid: string }> {
  const { db, fs, uid } = await getBackend();
  const snap = await fs.getDoc(fs.doc(db, "challenges", code));
  return { challenge: snap.exists() ? (snap.data() as Challenge) : null, uid };
}

/** Record the opponent's results. Security rules only allow this once, from a different player. */
export async function submitOpponent(
  code: string,
  nickname: string,
  results: RoundResult[],
): Promise<Challenge> {
  const { db, fs, uid } = await getBackend();
  const ref = fs.doc(db, "challenges", code);
  await fs.updateDoc(ref, { opponent: makePlayer(uid, nickname, results) });
  invalidateCache();
  return (await fs.getDoc(ref)).data() as Challenge;
}

/**
 * Challenges you created or played, via two uid-filtered queries (matches the rules).
 * No orderBy, so no composite index is needed: callers sort by createdAt themselves.
 * Results are cached for 30 s so switching between Inbox, Friends and Stats costs one read.
 */
export async function listMine(max = 100): Promise<{ challenges: Challenge[]; uid: string }> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  const { db, fs, uid } = await getBackend();
  const col = fs.collection(db, "challenges");
  const run = (field: string) =>
    fs.getDocs(fs.query(col, fs.where(field, "==", uid), fs.limit(max)));
  const [a, b] = await Promise.all([run("challenger.uid"), run("opponent.uid")]);
  const value = { challenges: [...a.docs, ...b.docs].map((d) => d.data() as Challenge), uid };
  cache = { at: Date.now(), value };
  return value;
}
