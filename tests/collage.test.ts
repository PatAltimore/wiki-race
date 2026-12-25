import { describe, expect, it } from "vitest";
import { layoutCollage, MAX_ASPECT, MIN_ASPECT } from "../src/game/collage";

const GAP = 6;

describe("collage layout", () => {
  const sets: Record<string, number[]> = {
    squares: [1, 1, 1, 1, 1, 1],
    mixed: [1.5, 0.67, 1, 2, 0.5, 1.33, 0.75, 1.78, 1],
    wide: [2.4, 2.4, 2.4, 2.4],
    tall: [0.45, 0.45, 0.45, 0.45, 0.45, 0.45],
    sixteen: Array.from({ length: 16 }, (_, i) => [1, 1.5, 0.67, 1.33][i % 4]),
  };

  it.each([
    ["phone portrait", 355, 600],
    ["phone landscape", 700, 280],
    ["desktop", 600, 640],
  ])("fits every picture inside the space, at its own shape (%s)", (_name, W, H) => {
    for (const [, aspects] of Object.entries(sets)) {
      const c = layoutCollage(aspects, W, H, GAP);
      const seen = new Set<number>();
      let totalH = -GAP;
      for (const row of c.rows) {
        totalH += row.h + GAP;
        expect(row.w).toBeLessThanOrEqual(W + 0.5);
        for (const t of row.tiles) {
          seen.add(t.index);
          const a = Math.min(MAX_ASPECT, Math.max(MIN_ASPECT, aspects[t.index]));
          expect(t.w / t.h).toBeCloseTo(a, 5); // uncropped, apart from the aspect clamp
          expect(t.w).toBeGreaterThan(20);
          expect(t.h).toBeGreaterThan(20);
        }
      }
      expect(totalH).toBeLessThanOrEqual(H + 0.5);
      expect(seen.size).toBe(aspects.length); // all on screen
    }
  });

  it("is deterministic, so a resize doesn't shuffle the pictures", () => {
    const a = layoutCollage(sets.mixed, 355, 600, GAP);
    const b = layoutCollage(sets.mixed, 355, 600, GAP);
    expect(a.rows.map((r) => r.tiles.map((t) => t.index))).toEqual(b.rows.map((r) => r.tiles.map((t) => t.index)));
  });

  it("copes with empty input, bad aspects and no space", () => {
    expect(layoutCollage([], 300, 300).rows).toEqual([]);
    expect(layoutCollage([1, 1], 0, 300).rows).toEqual([]);
    const c = layoutCollage([NaN, 0, -2], 300, 400, GAP);
    expect(c.rows.flatMap((r) => r.tiles)).toHaveLength(3);
  });
});

describe("keeping the arrangement", () => {
  const aspects = [1.5, 0.67, 1, 2, 0.5, 1.33, 0.75, 1.78, 1];
  const where = (c: ReturnType<typeof layoutCollage>) => c.rows.map((r) => r.tiles.map((t) => t.index));

  it("rescales without moving a picture when the height shrinks", () => {
    const a = layoutCollage(aspects, 355, 600, 6);
    const b = layoutCollage(aspects, 355, 560, 6, 10, a.arrangement!);
    expect(where(b)).toEqual(where(a));
    const aH = a.rows.reduce((s, r) => s + r.h, 0);
    const bH = b.rows.reduce((s, r) => s + r.h, 0);
    expect(bH).toBeLessThanOrEqual(aH + 0.5);
    expect(bH + 6 * (b.rows.length - 1)).toBeLessThanOrEqual(560.5);
  });

  it("a fresh search on the smaller space may choose differently, which is why it is kept", () => {
    const fresh = layoutCollage(aspects, 355, 300, 6);
    expect(fresh.rows.flatMap((r) => r.tiles)).toHaveLength(aspects.length);
  });
});
