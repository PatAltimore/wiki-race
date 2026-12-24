import { describe, expect, it } from "vitest";
import { FEED_SIZE, ROUNDS, buildMatch, roundView } from "../src/game/match";
import { scoreForTime } from "../src/game/scoring";
import type { Candidate } from "../src/wiki/types";

const pool = (n: number): Candidate[] =>
  Array.from({ length: n }, (_, i) => ({
    pageId: i + 1,
    title: `Article ${i + 1}`,
    description: "",
    thumbUrl: `https://upload.wikimedia.org/${i}.jpg`,
    width: 400,
    height: 400,
    fileName: `F${i}.jpg`,
  }));

describe("scoreForTime", () => {
  it("is 1000 at 0 ms and 0 at 30 s and beyond", () => {
    expect(scoreForTime(0)).toBe(1000);
    expect(scoreForTime(30_000)).toBe(0);
    expect(scoreForTime(45_000)).toBe(0);
  });
  it("falls linearly", () => {
    expect(scoreForTime(15_000)).toBe(500);
    expect(scoreForTime(3_000)).toBe(900);
  });
  it("never goes negative or above 1000", () => {
    expect(scoreForTime(-5)).toBe(1000);
    expect(scoreForTime(29_999)).toBeGreaterThanOrEqual(0);
  });
});

describe("buildMatch", () => {
  const m = buildMatch("animals", pool(60));

  it("has one feed of 20 unique images and 5 rounds", () => {
    expect(m.feed).toHaveLength(FEED_SIZE);
    expect(new Set(m.feed.map((c) => c.pageId)).size).toBe(FEED_SIZE);
    expect(m.rounds).toHaveLength(ROUNDS);
  });

  it("picks 5 different targets from inside the feed", () => {
    const idx = m.rounds.map((r) => r.targetIndex);
    expect(new Set(idx).size).toBe(ROUNDS);
    for (const i of idx) expect(i).toBeGreaterThanOrEqual(0), expect(i).toBeLessThan(FEED_SIZE);
  });

  it("roundView exposes the target and earlier answers, with the same feed every round", () => {
    const views = m.rounds.map((_, i) => roundView(m, i));
    expect(views[0].done).toEqual([]);
    expect(views[3].done).toEqual(m.rounds.slice(0, 3).map((r) => r.targetIndex));
    for (const v of views) {
      expect(v.feed).toBe(m.feed);
      expect(v.feed[v.targetIndex]).toBe(v.target);
    }
  });

  it("works with the smallest allowed pool", () => {
    expect(() => buildMatch("food", pool(FEED_SIZE))).not.toThrow();
  });

  it("throws when the pool is too small", () => {
    expect(() => buildMatch("food", pool(FEED_SIZE - 1))).toThrow(/Not enough/);
  });

  it("survives a JSON round trip", () => {
    expect(JSON.parse(JSON.stringify(m))).toEqual(m);
  });
});

import { HINT_MULTIPLIER, scoreForRound } from "../src/game/scoring";

describe("hint cost", () => {
  it("takes 25% off when the hint was revealed", () => {
    expect(HINT_MULTIPLIER).toBe(0.75);
    expect(scoreForRound(0, false)).toBe(1000);
    expect(scoreForRound(0, true)).toBe(750);
    expect(scoreForRound(15_000, true)).toBe(375);
    expect(scoreForRound(30_000, true)).toBe(0);
  });
});
