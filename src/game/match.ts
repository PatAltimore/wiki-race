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

/** One round: which image in the shared feed to find. */
export interface Round {
  targetIndex: number;
}

/**
 * A match shows the same FEED_SIZE images, in the same order, in every round.
 * Each round's target is one of them, and no image is a target twice, so players can
 * rule out images that were already answers. Plain JSON, so it can be stored and replayed.
 */
export interface Match {
  theme: ThemeId;
  feed: Candidate[];
  rounds: Round[];
}

/** A round with everything the screens need. */
export interface RoundView {
  target: Candidate;
  feed: Candidate[];
  targetIndex: number;
  /** Feed indices that were the answer in earlier rounds. */
  done: number[];
}

export function roundView(match: Match, i: number): RoundView {
  const targetIndex = match.rounds[i].targetIndex;
  return {
    target: match.feed[targetIndex],
    feed: match.feed,
    targetIndex,
    done: match.rounds.slice(0, i).map((r) => r.targetIndex),
  };
}

/** Smallest pool that can fill the feed. */
export const MIN_POOL = FEED_SIZE;

export function buildMatch(
  theme: ThemeId,
  pool: readonly Candidate[],
  random: () => number = Math.random,
): Match {
  if (pool.length < MIN_POOL) {
    throw new Error(`Not enough images (${pool.length}) to build a match; need ${MIN_POOL}.`);
  }
  const feed = shuffle(pool, random).slice(0, FEED_SIZE);
  const order = shuffle(
    feed.map((_, i) => i),
    random,
  ).slice(0, ROUNDS);
  return { theme, feed, rounds: order.map((targetIndex) => ({ targetIndex })) };
}
