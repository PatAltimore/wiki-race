import { shuffle, type ThemeId } from "../wiki/api";
import type { Candidate } from "../wiki/types";
import { getMode, type ModeId } from "./levels";

export interface RoundResult {
  title: string;
  found: boolean;
  timeMs: number;
  wrongTaps: number;
  points: number;
  /** The hint was revealed, which costs 25% of the round's points. Missing on older matches. */
  hinted?: boolean;
}

export const ROUNDS = 5;
export const FEED_SIZE = 20; // normal mode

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
  /** Difficulty; matches saved before levels existed have none and count as normal. */
  mode?: ModeId;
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

/** Smallest pool that can fill the (default-size) feed. */
export const MIN_POOL = FEED_SIZE;

export function buildMatch(
  theme: ThemeId,
  pool: readonly Candidate[],
  random: () => number = Math.random,
  modeId: ModeId = "normal",
): Match {
  const mode = getMode(modeId);
  if (pool.length < mode.feedSize) {
    throw new Error(`Not enough images (${pool.length}) to build a match; need ${mode.feedSize}.`);
  }
  const feed = shuffle(pool, random).slice(0, mode.feedSize);
  const order = shuffle(
    feed.map((_, i) => i),
    random,
  ).slice(0, ROUNDS);
  return { theme, mode: mode.id, feed, rounds: order.map((targetIndex) => ({ targetIndex })) };
}
