import { shuffle, type ThemeId } from "../wiki/api";
import type { Candidate } from "../wiki/types";
import { getMode, type ModeId } from "./levels";
import { ROUNDS } from "./match";

/** One Grid-style round: the pictures on screen (the target is one of them). */
export interface GridRound {
  target: Candidate;
  options: Candidate[];
  targetIndex: number;
}

/** Five rounds, each with its own board. `feed` lists every picture used, for the credits. */
export interface GridMatch {
  theme: ThemeId;
  mode: ModeId;
  rounds: GridRound[];
  feed: Candidate[];
}

/** Pictures needed in the pool: five different targets plus enough decoys to fill a board. */
export function gridPoolNeeded(modeId: ModeId): number {
  return ROUNDS + getMode(modeId).gridSize - 1;
}

/**
 * Targets are five different pictures. Decoys come from everything else, so an answer from
 * one round never appears as a decoy in another; decoys may repeat between rounds.
 */
export function buildGridMatch(
  theme: ThemeId,
  pool: readonly Candidate[],
  random: () => number = Math.random,
  modeId: ModeId = "normal",
): GridMatch {
  const mode = getMode(modeId);
  const need = gridPoolNeeded(mode.id);
  if (pool.length < need) throw new Error(`Not enough images (${pool.length}) to build a grid match; need ${need}.`);
  const mixed = shuffle(pool, random);
  const targets = mixed.slice(0, ROUNDS);
  const decoyPool = mixed.slice(ROUNDS);
  const used = new Map<number, Candidate>();
  const rounds = targets.map((target): GridRound => {
    const decoys = shuffle(decoyPool, random).slice(0, mode.gridSize - 1);
    const options = shuffle([target, ...decoys], random);
    for (const c of options) used.set(c.pageId, c);
    return { target, options, targetIndex: options.indexOf(target) };
  });
  return { theme, mode: mode.id, rounds, feed: [...used.values()] };
}
