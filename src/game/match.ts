import { shuffle, type ThemeId } from "../wiki/api";
import type { Candidate } from "../wiki/types";

export interface RoundResult {
  title: string;
  found: boolean;
  timeMs: number;
  wrongTaps: number;
  points: number;
}

export const ROUNDS = 5;
export const FEED_SIZE = 30;

export interface Round {
  target: Candidate;
  /** FEED_SIZE candidates in display order; the target is among them. */
  feed: Candidate[];
  targetIndex: number;
}

/** Plain JSON-serializable match, so it can be stored and replayed later. */
export interface Match {
  theme: ThemeId;
  rounds: Round[];
}

/** Smallest pool that can fill a feed for every round. */
export const MIN_POOL = FEED_SIZE;

/**
 * 5 targets, each with 29 decoys from the same pool, shuffled.
 * Decoys may repeat across rounds but never include the round's own target,
 * and never duplicate within a feed.
 */
export function buildMatch(
  theme: ThemeId,
  pool: readonly Candidate[],
  random: () => number = Math.random,
): Match {
  if (pool.length < MIN_POOL) {
    throw new Error(`Not enough images (${pool.length}) to build a match; need ${MIN_POOL}.`);
  }
  const shuffled = shuffle(pool, random);
  const targets = shuffled.slice(0, ROUNDS);
  const rounds = targets.map((target): Round => {
    const decoys = shuffle(
      pool.filter((c) => c.pageId !== target.pageId),
      random,
    ).slice(0, FEED_SIZE - 1);
    const targetIndex = Math.floor(random() * FEED_SIZE);
    const feed = [...decoys];
    feed.splice(targetIndex, 0, target);
    return { target, feed, targetIndex };
  });
  return { theme, rounds };
}
