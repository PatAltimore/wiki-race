import { describe, expect, it } from "vitest";
import {
  CODE_LENGTH,
  challengeLink,
  cleanNickname,
  compare,
  generateCode,
  makePlayer,
  normalizeCode,
} from "../src/challenges/model";
import type { RoundResult } from "../src/game/match";

const r = (points: number, found = points > 0): RoundResult => ({
  title: "T",
  found,
  timeMs: 1000,
  wrongTaps: 0,
  points,
});

describe("codes", () => {
  it("generates codes of the right length from the safe alphabet", () => {
    for (let i = 0; i < 50; i++) {
      const c = generateCode();
      expect(c).toHaveLength(CODE_LENGTH);
      expect(normalizeCode(c)).toBe(c);
    }
  });
  it("normalizes case and whitespace, rejects bad codes", () => {
    expect(normalizeCode(" ab23cd ")).toBe("AB23CD");
    expect(normalizeCode("AB12C")).toBeNull();
    expect(normalizeCode("AB10CD")).toBeNull(); // 0 and 1 are not in the alphabet
    expect(normalizeCode("../etc")).toBeNull();
  });
});

describe("compare", () => {
  const c = makePlayer("a", "Ann", [r(900), r(0), r(500), r(500), r(100)]);
  const o = makePlayer("b", "Bo", [r(800), r(300), r(500), r(400), r(100)]);

  it("sums totals", () => {
    expect(c.total).toBe(2000);
    expect(o.total).toBe(2100);
  });
  it("picks per-round and overall winners", () => {
    const cmp = compare(c, o);
    expect(cmp.rows.map((x) => x.winner)).toEqual([
      "challenger",
      "opponent",
      "tie",
      "challenger",
      "tie",
    ]);
    expect(cmp.winner).toBe("opponent");
  });
  it("reports an overall tie", () => {
    expect(compare(c, c).winner).toBe("tie");
  });
});

describe("misc", () => {
  it("builds the share link with a hash route", () => {
    expect(challengeLink("AB12CD", { origin: "https://x.github.io", pathname: "/wiki-race/" })).toBe(
      "https://x.github.io/wiki-race/#/c/AB12CD",
    );
  });
  it("cleans nicknames", () => {
    expect(cleanNickname("  Pat   the  Great ")).toBe("Pat the Great");
    expect(cleanNickname("x".repeat(50))).toHaveLength(20);
  });
});

import { buildInbox, type Challenge } from "../src/challenges/model";
import { resultEmojis, shareText, tierOf } from "../src/share";

const ch = (code: string, cu: string, ou: string | null, at: number): Challenge => ({
  code,
  theme: "food",
  challenger: makePlayer(cu, "C", [r(500)]),
  opponent: ou ? makePlayer(ou, "O", [r(400)]) : null,
  createdAt: at,
});

describe("buildInbox", () => {
  const me = "me";
  const mine = [
    ch("AAAAAA", me, null, 1),
    ch("BBBBBB", me, "x", 2),
    ch("CCCCCC", "y", me, 3),
    ch("BBBBBB", me, "x", 2), // duplicate from the two queries
  ];
  const opened = [ch("DDDDDD", "z", null, 4), ch("EEEEEE", "z", "q", 5), ch("FFFFFF", me, null, 6)];
  const inbox = buildInbox(mine, opened, me);

  it("splits sections and de-duplicates", () => {
    expect(inbox.waitingOnThem.map((c) => c.code)).toEqual(["AAAAAA"]);
    expect(inbox.finished.map((c) => c.code)).toEqual(["CCCCCC", "BBBBBB"]);
  });
  it("only lists opened challenges that are still unplayed and not your own", () => {
    expect(inbox.waitingOnYou.map((c) => c.code)).toEqual(["DDDDDD"]);
  });
});

describe("share", () => {
  it("tiers rounds by points", () => {
    expect(tierOf(r(900))).toBe("great");
    expect(tierOf(r(400))).toBe("good");
    expect(tierOf(r(50))).toBe("slow");
    expect(tierOf(r(0))).toBe("miss");
  });
  it("builds share text with emojis and link", () => {
    const text = shareText({
      heading: "You won!",
      subtitle: "Food",
      lines: [{ name: "Ann", total: 2000, results: [r(900), r(0)] }],
      link: "https://x/#/c/AB23CD",
    });
    expect(text).toContain("Ann: 2000 🟩🟥");
    expect(text.endsWith("https://x/#/c/AB23CD")).toBe(true);
    expect(resultEmojis([])).toBe("");
  });
});
