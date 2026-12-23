import { describe, expect, it } from "vitest";
import { makePlayer, type Challenge } from "../src/challenges/model";
import { computeStats, friendSummaries, streaks, toGames } from "../src/challenges/stats";
import type { RoundResult } from "../src/game/match";

const rr = (points: number, timeMs = 5000): RoundResult => ({
  title: "T",
  found: points > 0,
  timeMs,
  wrongTaps: 0,
  points,
});
/** A challenge where each side's 5 rounds all score the given points. */
const ch = (
  code: string,
  at: number,
  c: [string, string, number],
  o: [string, string, number] | null,
  theme = "food",
): Challenge => ({
  code,
  theme,
  createdAt: at,
  challenger: makePlayer(c[0], c[1], Array(5).fill(rr(c[2]))),
  opponent: o ? makePlayer(o[0], o[1], Array(5).fill(rr(o[2]))) : null,
});

const ME = "me";
// Oldest to newest: win vs Bo, loss vs Bo, win vs Bo (me as opponent), win vs Cy, tie vs Cy.
const data: Challenge[] = [
  ch("A", 1, [ME, "Me", 500], ["bo", "Bo", 100]),
  ch("B", 2, [ME, "Me", 100], ["bo", "Bo", 500]),
  ch("C", 3, ["bo", "Bo", 100], [ME, "Me", 500]),
  ch("D", 4, [ME, "Me", 500], ["cy", "Cy", 100], "space"),
  ch("E", 5, ["cy", "Cy", 300], [ME, "Me", 300], "space"),
  ch("F", 6, [ME, "Me", 500], null), // unfinished: ignored
  ch("G", 7, ["x", "X", 500], ["y", "Y", 100]), // not mine: ignored
];

describe("toGames", () => {
  const games = toGames([...data, data[0]], ME); // duplicate A as the two queries would
  it("keeps finished games involving me, once each, oldest first", () => {
    expect(games.map((g) => g.code)).toEqual(["A", "B", "C", "D", "E"]);
  });
  it("sees both sides correctly", () => {
    expect(games[2].me.uid).toBe(ME);
    expect(games[2].them.nickname).toBe("Bo");
    expect(games.map((g) => g.result)).toEqual(["win", "loss", "win", "win", "tie"]);
  });
});

describe("streaks", () => {
  it("counts consecutive wins and resets on a loss or tie", () => {
    const g = toGames(data, ME);
    expect(streaks(g)).toEqual({ current: 0, best: 2 }); // ends on a tie
    expect(streaks(g.slice(0, 4))).toEqual({ current: 2, best: 2 });
    expect(streaks([])).toEqual({ current: 0, best: 0 });
  });
});

describe("friendSummaries", () => {
  const f = friendSummaries(toGames(data, ME));
  it("groups by opponent, newest first", () => {
    expect(f.map((x) => x.nickname)).toEqual(["Cy", "Bo"]);
  });
  it("tracks the record and per-friend streak", () => {
    const bo = f.find((x) => x.uid === "bo")!;
    expect([bo.played, bo.wins, bo.losses, bo.ties]).toEqual([3, 2, 1, 0]);
    expect(bo.streak).toBe(1);
    expect(bo.bestStreak).toBe(1);
    const cy = f.find((x) => x.uid === "cy")!;
    expect([cy.wins, cy.ties, cy.streak]).toEqual([1, 1, 0]);
  });
  it("uses the latest nickname", () => {
    const renamed = [...data, ch("H", 9, ["bo", "Bobby", 100], [ME, "Me", 500])];
    expect(friendSummaries(toGames(renamed, ME)).find((x) => x.uid === "bo")!.nickname).toBe("Bobby");
  });
});

describe("computeStats", () => {
  const s = computeStats(toGames(data, ME));
  it("totals results", () => {
    expect([s.played, s.wins, s.losses, s.ties]).toEqual([5, 3, 1, 1]);
    expect(s.winRate).toBeCloseTo(0.6);
    expect(s.bestStreak).toBe(2);
  });
  it("averages find time and accuracy over rounds", () => {
    expect(s.avgFindMs).toBe(5000);
    expect(s.accuracy).toBe(1);
    expect(s.avgPoints).toBeCloseTo((500 + 100 + 500 + 500 + 300) / 5);
  });
  it("ranks themes by average points", () => {
    expect(s.themes.map((t) => t.theme)).toEqual(["space", "food"]);
    expect(s.bestTheme).toMatchObject({ theme: "space", games: 2, avgPoints: 400 });
  });
  it("handles no games and misses", () => {
    const e = computeStats([]);
    expect(e.winRate).toBeNull();
    expect(e.bestTheme).toBeNull();
    expect(e.avgFindMs).toBeNull();
    const miss = computeStats(toGames([ch("Z", 1, [ME, "Me", 0], ["b", "B", 100])], ME));
    expect(miss.accuracy).toBe(0);
    expect(miss.avgFindMs).toBeNull();
  });
});
