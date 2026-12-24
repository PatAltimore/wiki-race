import { xpKey } from "../wiki/custom";
import { getMode, levelFor, xpForMatch, type Mode, type ModeId } from "./levels";

const KEY = "wikirace.xp";

/** XP per theme, kept on this device. */
export function loadXp(): Record<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    const out: Record<string, number> = {};
    if (raw && typeof raw === "object") {
      for (const [k, v] of Object.entries(raw)) {
        if (typeof v === "number" && Number.isFinite(v) && v >= 0) out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function xpFor(theme: string): number {
  return loadXp()[xpKey(theme)] ?? 0;
}

export function levelOf(theme: string): number {
  return levelFor(xpFor(theme));
}

export interface XpGain {
  theme: string;
  mode: Mode;
  points: number;
  gained: number;
  before: number;
  after: number;
  levelBefore: number;
  levelAfter: number;
}

/** Add the XP for a finished match. Call once per match, when it ends. */
export function awardXp(theme: string, modeId: ModeId | string | undefined, points: number): XpGain {
  const mode = getMode(modeId);
  const all = loadXp();
  const key = xpKey(theme);
  const before = all[key] ?? 0;
  const gained = xpForMatch(points, mode);
  const after = before + gained;
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...all, [key]: after }));
  } catch {
    /* session only */
  }
  return {
    theme,
    mode,
    points,
    gained,
    before,
    after,
    levelBefore: levelFor(before),
    levelAfter: levelFor(after),
  };
}
