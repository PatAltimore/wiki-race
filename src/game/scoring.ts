export const MAX_POINTS = 1000;
export const ROUND_LIMIT_MS = 30_000;
export const WRONG_PENALTY_MS = 5_000;

/** Points for a round: 1000 falling linearly to 0 at 30 s. Time includes penalties. */
export function scoreForTime(totalMs: number): number {
  if (totalMs >= ROUND_LIMIT_MS) return 0;
  return Math.round(MAX_POINTS * (1 - Math.max(0, totalMs) / ROUND_LIMIT_MS));
}

/** Revealing the hint keeps this share of the round's points. */
export const HINT_MULTIPLIER = 0.75;

/** Points for a round, with the hint cost applied when the hint was revealed. */
export function scoreForRound(totalMs: number, hinted: boolean): number {
  const base = scoreForTime(totalMs);
  return hinted ? Math.round(base * HINT_MULTIPLIER) : base;
}

/** Grid style: every wrong tap costs this share of the round's points. */
export const GRID_PENALTY_STEP = 0.25;
/** Misses that take the penalty to 100%: the player is out for the round. */
export const GRID_MAX_MISSES = 4;

/** Share of the round's points still on offer after this many misses (1, 0.75, 0.5, 0.25, 0). */
export function gridValue(misses: number): number {
  return Math.max(0, 1 - GRID_PENALTY_STEP * misses);
}

/** Grid style: full points for a right answer, minus 25% per miss; no time pressure. */
export function scoreForGrid(misses: number, hinted: boolean): number {
  if (misses >= GRID_MAX_MISSES) return 0;
  const base = Math.round(MAX_POINTS * gridValue(misses));
  return hinted ? Math.round(base * HINT_MULTIPLIER) : base;
}
