import { describe, expect, it, vi } from "vitest";
import {
  LEVEL_XP,
  MAX_LEVEL,
  MODES,
  getMode,
  isUnlocked,
  levelFor,
  progressFor,
  xpForMatch,
} from "../src/game/levels";
import { awardXp, levelOf, loadXp } from "../src/game/progress";
import { buildMatch } from "../src/game/match";
import { WikiClient } from "../src/wiki/api";
import type { Candidate } from "../src/wiki/types";

const pool = (n: number): Candidate[] =>
  Array.from({ length: n }, (_, i) => ({
    pageId: i + 1,
    title: `A${i}`,
    description: "",
    thumbUrl: `https://upload.wikimedia.org/${i}.jpg`,
    width: 400,
    height: 400,
    fileName: `F${i}.jpg`,
  }));

function stubStorage() {
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  });
  return store;
}

describe("levels", () => {
  it("maps XP to levels at the thresholds", () => {
    expect(levelFor(0)).toBe(1);
    expect(levelFor(LEVEL_XP[1] - 1)).toBe(1);
    expect(levelFor(LEVEL_XP[1])).toBe(2);
    expect(levelFor(LEVEL_XP[4])).toBe(MAX_LEVEL);
    expect(levelFor(10_000_000)).toBe(MAX_LEVEL);
  });
  it("reports progress inside a level, and none at the top", () => {
    expect(progressFor(3500)).toMatchObject({ level: 2, into: 500, span: 5000 });
    expect(progressFor(99_999)).toMatchObject({ level: MAX_LEVEL, into: null });
  });
  it("scales XP by the mode multiplier", () => {
    expect(xpForMatch(2000, getMode("normal"))).toBe(2000);
    expect(xpForMatch(2000, getMode("hard"))).toBe(2500);
    expect(xpForMatch(-5, getMode("normal"))).toBe(0);
  });
  it("gets harder with each mode and unlocks in order", () => {
    for (let i = 1; i < MODES.length; i++) {
      expect(MODES[i].minLevel).toBeGreaterThanOrEqual(MODES[i - 1].minLevel);
      expect(MODES[i].xpMultiplier).toBeGreaterThan(MODES[i - 1].xpMultiplier);
    }
    expect(isUnlocked(getMode("hard"), 1, "food")).toBe(false);
    expect(isUnlocked(getMode("hard"), 2, "food")).toBe(true);
    expect(isUnlocked(getMode("normal"), 1, "chaos")).toBe(true);
  });
  it("never offers lookalikes for chaos", () => {
    expect(isUnlocked(getMode("lookalikes"), 5, "chaos")).toBe(false);
    expect(isUnlocked(getMode("lookalikes"), 5, "space")).toBe(true);
  });
  it("has an easy mode of 10 images that is open from level 1", () => {
    const easy = getMode("easy");
    expect(easy.feedSize).toBe(10);
    expect(isUnlocked(easy, 1, "chaos")).toBe(true);
    expect(buildMatch("food", pool(10), Math.random, "easy").rounds).toHaveLength(5);
  });
  it("falls back to normal for unknown or missing modes", () => {
    expect(getMode(undefined).id).toBe("normal");
    expect(getMode("nonsense").id).toBe("normal");
  });
});

describe("awardXp", () => {
  it("adds per-theme XP, remembers it, and reports a level-up", () => {
    stubStorage();
    const g = awardXp("food", "normal", 3200);
    expect(g).toMatchObject({ gained: 3200, before: 0, after: 3200, levelBefore: 1, levelAfter: 2 });
    expect(loadXp()).toEqual({ food: 3200 });
    expect(levelOf("food")).toBe(2);
    expect(levelOf("space")).toBe(1);
    const g2 = awardXp("food", "hard", 1000);
    expect(g2.gained).toBe(1250);
    expect(g2.before).toBe(3200);
  });
  it("ignores corrupt stored data", () => {
    const store = stubStorage();
    store.set("wikirace.xp", '{"food":"lots","art":-4,"space":120}');
    expect(loadXp()).toEqual({ space: 120 });
  });
});

describe("buildMatch with modes", () => {
  it("uses the mode's feed size and records the mode", () => {
    const m = buildMatch("food", pool(80), Math.random, "master");
    expect(m.mode).toBe("master");
    expect(m.feed).toHaveLength(40);
    expect(new Set(m.rounds.map((r) => r.targetIndex)).size).toBe(5);
  });
  it("needs a pool as large as the mode's feed", () => {
    expect(() => buildMatch("food", pool(35), Math.random, "master")).toThrow(/need 40/);
    expect(() => buildMatch("food", pool(35), Math.random, "hard")).not.toThrow();
  });
});

describe("lookalike pools", () => {
  const page = (id: number) => ({
    pageid: id,
    title: `T${id}`,
    pageimage: `F${id}.jpg`,
    thumbnail: { source: "https://upload.wikimedia.org/x.jpg", width: 400, height: 400 },
  });
  const respond = (n: number, base: number) =>
    new Response(JSON.stringify({ query: { pages: Array.from({ length: n }, (_, i) => page(base + i)) } }));

  it("merges one family's categories and returns once big enough", async () => {
    const urls: string[] = [];
    const client = new WikiClient({
      sleep: async () => {},
      random: () => 0, // deterministic group order
      fetchFn: (async (u: string) => {
        urls.push(u);
        return respond(20, urls.length * 100);
      }) as unknown as typeof fetch,
    });
    const pool = await client.fetchLookalikePool("space", 30);
    expect(pool.length).toBeGreaterThanOrEqual(30);
    // Only the categories of a single family were requested (at most 2 for space).
    expect(urls.length).toBeLessThanOrEqual(2);
  });

  it("tries another family when the first is too small, then gives up with a clear error", async () => {
    const client = new WikiClient({
      sleep: async () => {},
      fetchFn: (async () => respond(5, 1)) as unknown as typeof fetch,
    });
    await expect(client.fetchLookalikePool("food", 30)).rejects.toThrow(/Not enough lookalike images/);
  });

  it("is not available for chaos", async () => {
    const client = new WikiClient({ sleep: async () => {}, fetchFn: (async () => respond(1, 1)) as unknown as typeof fetch });
    await expect(client.fetchPool("chaos", 30, true)).rejects.toThrow(/Lookalikes isn.t available/);
  });
});

import { gridLayout } from "../src/game/levels";
import { GRID_MAX_MISSES, gridTimeShare, scoreForGrid } from "../src/game/scoring";
import { buildGridMatch, gridPoolNeeded } from "../src/game/grid";
import { ROUNDS } from "../src/game/match";

describe("grid style", () => {
  const cand = (i: number) => ({ pageId: i, title: `T${i}`, description: "", thumbUrl: `u${i}`, width: 1, height: 1, fileName: `f${i}.jpg` });
  const pool = Array.from({ length: 60 }, (_, i) => cand(i));

  it("is worth full points inside a second, falling linearly to 0 at 30 s", () => {
    expect([0, 500, 1000].map((ms) => scoreForGrid(0, false, ms))).toEqual([1000, 1000, 1000]);
    expect(scoreForGrid(0, false, 15_500)).toBe(500); // halfway between 1 s and 30 s
    expect(scoreForGrid(0, false, 30_000)).toBe(0);
    expect(scoreForGrid(0, false, 45_000)).toBe(0);
    expect(gridTimeShare(1_000)).toBe(1);
  });

  it("takes 25% off per miss on top of the time, and four misses mean 0", () => {
    expect([0, 1, 2, 3, 4].map((m) => scoreForGrid(m, false, 500))).toEqual([1000, 750, 500, 250, 0]);
    expect(GRID_MAX_MISSES).toBe(4);
    expect(scoreForGrid(1, false, 15_500)).toBe(375); // 500 x 0.75
    expect(scoreForGrid(1, true, 500)).toBe(563); // 750 x 0.75 hint
    expect(scoreForGrid(4, true, 500)).toBe(0);
  });

  it("sizes boards per mode and fits them to rows and columns", () => {
    expect(MODES.map((m) => m.gridSize)).toEqual([4, 6, 9, 12, 16, 12]);
    for (const m of MODES) {
      const { cols, rows } = gridLayout(m.gridSize);
      expect(cols * rows).toBeGreaterThanOrEqual(m.gridSize);
      expect(cols * rows - m.gridSize).toBeLessThan(cols); // no empty row
    }
  });

  it("builds five boards with distinct targets, each on its own board once", () => {
    for (const m of MODES) {
      const g = buildGridMatch("animals", pool, Math.random, m.id);
      expect(g.rounds).toHaveLength(ROUNDS);
      expect(new Set(g.rounds.map((r) => r.target.pageId)).size).toBe(ROUNDS);
      const targets = new Set(g.rounds.map((r) => r.target.pageId));
      for (const r of g.rounds) {
        expect(r.options).toHaveLength(m.gridSize);
        expect(new Set(r.options.map((c) => c.pageId)).size).toBe(m.gridSize);
        expect(r.options[r.targetIndex]).toBe(r.target);
        // no other round's answer appears as a decoy
        expect(r.options.filter((c) => targets.has(c.pageId) && c !== r.target)).toEqual([]);
      }
    }
  });

  it("refuses a pool that is too small", () => {
    expect(() => buildGridMatch("animals", pool.slice(0, gridPoolNeeded("master") - 1), Math.random, "master")).toThrow();
  });
});
