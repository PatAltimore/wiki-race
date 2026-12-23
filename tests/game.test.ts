import { describe, expect, it } from "vitest";
import { FEED_SIZE, ROUNDS, buildMatch } from "../src/game/match";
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

  it("has 5 rounds of 30 unique images each", () => {
    expect(m.rounds).toHaveLength(ROUNDS);
    for (const r of m.rounds) {
      expect(r.feed).toHaveLength(FEED_SIZE);
      expect(new Set(r.feed.map((c) => c.pageId)).size).toBe(FEED_SIZE);
    }
  });

  it("places the target exactly once, at targetIndex", () => {
    for (const r of m.rounds) {
      expect(r.feed[r.targetIndex].pageId).toBe(r.target.pageId);
      expect(r.feed.filter((c) => c.pageId === r.target.pageId)).toHaveLength(1);
    }
  });

  it("uses 5 different targets", () => {
    expect(new Set(m.rounds.map((r) => r.target.pageId)).size).toBe(ROUNDS);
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
