/** Difficulty modes, unlocked by theme level. Pure data and math: no DOM, no storage. */

export type ModeId = "easy" | "normal" | "hard" | "expert" | "master" | "lookalikes";

export interface Mode {
  id: ModeId;
  label: string;
  /** One line shown in the picker. */
  blurb: string;
  /** Theme level needed to play it. */
  minLevel: number;
  /** Images in the shared feed. */
  feedSize: number;
  /** Photos on screen at once in Grid style. */
  gridSize: number;
  /** Thumbnails per row: more columns means smaller pictures. */
  columns: 1 | 2 | 3;
  /** Decoys come from closely related articles (one family of categories). Not for Chaos. */
  lookalikes: boolean;
  /** XP earned per point scored. */
  xpMultiplier: number;
}

export const MODES: readonly Mode[] = [
  { id: "easy", label: "Easy", blurb: "10 images", minLevel: 1, feedSize: 10, gridSize: 4, columns: 1, lookalikes: false, xpMultiplier: 0.75 },
  { id: "normal", label: "Normal", blurb: "20 images", minLevel: 1, feedSize: 20, gridSize: 6, columns: 1, lookalikes: false, xpMultiplier: 1 },
  { id: "hard", label: "Hard", blurb: "30 images", minLevel: 2, feedSize: 30, gridSize: 9, columns: 1, lookalikes: false, xpMultiplier: 1.25 },
  { id: "expert", label: "Expert", blurb: "30 smaller images", minLevel: 3, feedSize: 30, gridSize: 12, columns: 2, lookalikes: false, xpMultiplier: 1.5 },
  { id: "master", label: "Master", blurb: "40 tiny images", minLevel: 4, feedSize: 40, gridSize: 16, columns: 3, lookalikes: false, xpMultiplier: 1.75 },
  { id: "lookalikes", label: "Lookalikes", blurb: "20 images from closely related articles", minLevel: 5, feedSize: 20, gridSize: 12, columns: 2, lookalikes: true, xpMultiplier: 2 },
];

export const DEFAULT_MODE: ModeId = "normal";
export const MODE_IDS: readonly string[] = MODES.map((m) => m.id);

export function getMode(id: string | undefined): Mode {
  return MODES.find((m) => m.id === id) ?? MODES.find((m) => m.id === DEFAULT_MODE)!;
}

/** Total XP needed to reach each level (index 0 is level 1). */
export const LEVEL_XP = [0, 3000, 8000, 16000, 28000] as const;
export const MAX_LEVEL = LEVEL_XP.length;

export function levelFor(xp: number): number {
  let level = 1;
  for (let i = 1; i < LEVEL_XP.length; i++) if (xp >= LEVEL_XP[i]) level = i + 1;
  return level;
}

export interface LevelProgress {
  level: number;
  xp: number;
  /** XP into the current level and the size of this level; null at max level. */
  into: number | null;
  span: number | null;
}

export function progressFor(xp: number): LevelProgress {
  const level = levelFor(xp);
  if (level >= MAX_LEVEL) return { level, xp, into: null, span: null };
  const start = LEVEL_XP[level - 1];
  return { level, xp, into: xp - start, span: LEVEL_XP[level] - start };
}

export function xpForMatch(totalPoints: number, mode: Mode): number {
  return Math.max(0, Math.round(totalPoints * mode.xpMultiplier));
}

/** Modes a player at this theme level may choose. Lookalikes also needs a themed pool. */
export function isUnlocked(mode: Mode, level: number, theme: string): boolean {
  if (mode.lookalikes && theme === "chaos") return false;
  return level >= mode.minLevel;
}

/** Columns and rows for a Grid-style board: it must fit one screen without scrolling. */
export function gridLayout(n: number): { cols: number; rows: number } {
  const cols = n <= 6 ? 2 : n <= 12 ? 3 : 4;
  return { cols, rows: Math.ceil(n / cols) };
}
