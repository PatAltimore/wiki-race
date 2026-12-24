export const MAX_POINTS = 1000;
export const ROUND_LIMIT_MS = 30_000;
export const WRONG_PENALTY_MS = 2_000;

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
