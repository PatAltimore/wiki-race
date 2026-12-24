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

/** Grid style time: full points up to this long, then falling linearly to 0 at ROUND_LIMIT_MS. */
export const GRID_FULL_POINTS_MS = 1_000;

/** Share of the points still available after this long (1 within a second, 0 from 30 s). */
export function gridTimeShare(timeMs: number): number {
  if (timeMs <= GRID_FULL_POINTS_MS) return 1;
  if (timeMs >= ROUND_LIMIT_MS) return 0;
  return (ROUND_LIMIT_MS - timeMs) / (ROUND_LIMIT_MS - GRID_FULL_POINTS_MS);
}

/**
 * Grid style: up to 1000 points, falling with time (full within 1 s, 0 at 30 s), and 25% off
 * for each miss. Four misses put you out. The hint keeps 75% of what is left.
 */
export function scoreForGrid(misses: number, hinted: boolean, timeMs: number): number {
  if (misses >= GRID_MAX_MISSES) return 0;
  const pts = MAX_POINTS * gridTimeShare(timeMs) * gridValue(misses) * (hinted ? HINT_MULTIPLIER : 1);
  return Math.round(pts);
}
