import { describe, expect, it } from "vitest";
import {
  BETWEEN_MS,
  AWAY_MS,
  GO_DELAY_MS,
  previewMsFor,
  PREPARE_TIMEOUT_MS,
  RoomEngine,
  type EngineDeps,
} from "../src/live/engine";
import type { ClientMsg, Wire } from "../src/live/protocol";
import type { Match } from "../src/game/match";
import type { Candidate } from "../src/wiki/types";

const cand = (i: number): Candidate => ({
  pageId: i,
  title: `Item ${i}`,
  description: `Desc ${i}`,
  thumbUrl: `https://upload.wikimedia.org/${i}.jpg`,
  width: 400,
  height: 400,
  fileName: `F${i}.jpg`,
});

/** One shared feed of 30; the target of round r is image r + 3. */
function fakeMatch(): Match {
  return {
    theme: "food",
    feed: Array.from({ length: 30 }, (_, i) => cand(i)),
    rounds: Array.from({ length: 5 }, (_, r) => ({ targetIndex: r + 3 })),
  };
}
const TARGET = (r: number) => r + 3;

/** Round 1 has the image preview before the countdown; later rounds only have the countdown. */
const FIRST = GO_DELAY_MS + previewMsFor(30);

function setup(opts: { build?: () => Promise<Match> } = {}) {
  let t = 1_000_000;
  const timers: { at: number; fn: () => void; dead: boolean }[] = [];
  const inbox = new Map<string, Wire[]>();
  const deps: EngineDeps = {
    now: () => t,
    setTimer: (fn, ms) => {
      const h = { at: t + ms, fn, dead: false };
      timers.push(h);
      return () => {
        h.dead = true;
      };
    },
    send: (id, msg) => {
      if (!inbox.has(id)) inbox.set(id, []);
      inbox.get(id)!.push(msg);
    },
    build: (opts.build as EngineDeps["build"] | undefined) ?? (async () => fakeMatch()),
    themes: ["food", "space", "chaos"],
  };
  const engine = new RoomEngine(deps, "ABC234");
  const advance = (ms: number) => {
    const end = t + ms;
    for (;;) {
      const next = timers.filter((x) => !x.dead && x.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      t = Math.max(t, next.at);
      next.dead = true;
      next.fn();
    }
    t = end;
  };
  const msgs = (id: string, type?: string) => (inbox.get(id) ?? []).filter((m) => !type || m.t === type);
  const last = (id: string, type: string) => msgs(id, type).at(-1) as any;
  const flush = () => new Promise((r) => setTimeout(r, 0));
  const send = (id: string, m: ClientMsg) => engine.handle(id, m);
  const join = (id: string, create = false) => engine.connect(id, id.toUpperCase(), create);
  return { engine, advance, msgs, last, flush, send, join, now: () => t, inbox };
}

/** Host "a" and players "b", "c" in the lobby. */
function lobby3() {
  const s = setup();
  expect(s.join("a", true)).toBeNull();
  expect(s.join("b")).toBeNull();
  expect(s.join("c")).toBeNull();
  return s;
}

async function startGame(s: ReturnType<typeof setup>, ids = ["a", "b", "c"]) {
  s.send("a", { t: "start", theme: "food" });
  await s.flush();
  for (const id of ids) s.send(id, { t: "ready" });
}

describe("joining", () => {
  it("rejects joining a room that was never created", () => {
    const s = setup();
    expect(s.join("a")?.code).toBe("not_found");
  });
  it("rejects creating a room that already exists", () => {
    const s = setup();
    s.join("a", true);
    expect(s.join("b", true)?.code).toBe("code_taken");
  });
  it("caps the room at 6 players", () => {
    const s = setup();
    s.join("a", true);
    for (const id of ["b", "c", "d", "e", "f"]) expect(s.join(id)).toBeNull();
    expect(s.join("g")?.code).toBe("full");
  });
  it("broadcasts the lobby with the host flagged", () => {
    const s = lobby3();
    const l = s.last("c", "lobby");
    expect(l.players.map((p: any) => p.nickname)).toEqual(["A", "B", "C"]);
    expect(l.players.find((p: any) => p.host).id).toBe("a");
  });
  it("sanitizes nicknames", () => {
    const s = setup();
    s.engine.connect("a", "  " + "x".repeat(50) + "  ", true);
    expect(s.last("a", "lobby").players[0].nickname).toHaveLength(20);
  });
});

describe("starting", () => {
  it("only the host can start, with enough players and a valid theme", () => {
    const s = setup();
    s.join("a", true);
    s.send("a", { t: "start", theme: "food" });
    expect(s.last("a", "error").code).toBe("too_few");
    s.join("b");
    s.send("b", { t: "start", theme: "food" });
    expect(s.last("b", "error").code).toBe("not_host");
    s.send("a", { t: "start", theme: "nope" });
    expect(s.last("a", "error").code).toBe("bad_theme");
  });

  it("passes the chosen mode to the builder and tells clients the layout", async () => {
    const built: string[][] = [];
    const s = setup({
      build: async (theme?: string, mode?: string) => {
        built.push([String(theme), String(mode)]);
        return fakeMatch();
      },
    } as never);
    s.join("a", true);
    s.join("b");
    s.send("a", { t: "start", theme: "space", mode: "expert" });
    await s.flush();
    expect(built).toEqual([["space", "expert"]]);
    const p = s.last("b", "prepare");
    expect(p).toMatchObject({ mode: "expert", columns: 2, theme: "space" });
  });

  it("rejects unknown modes and lookalikes for chaos", () => {
    const s = setup();
    s.join("a", true);
    s.join("b");
    s.send("a", { t: "start", theme: "food", mode: "nightmare" });
    expect(s.last("a", "error").code).toBe("bad_mode");
    s.send("a", { t: "start", theme: "chaos", mode: "lookalikes" });
    expect(s.last("a", "error").code).toBe("bad_mode");
  });

  it("builds, then prepares round 1 without revealing the target", async () => {
    const s = lobby3();
    s.send("a", { t: "start", theme: "food" });
    expect(s.last("b", "building").theme).toBe("food");
    await s.flush();
    const p = s.last("b", "prepare");
    expect(p.index).toBe(0);
    expect(p.feed).toHaveLength(30);
    expect(p.target.title).toBe("Item 3");
    expect(JSON.stringify(p)).not.toContain("targetIndex");
  });

  it("returns to the lobby and tells the host when building fails", async () => {
    const s = setup({ build: () => Promise.reject(new Error("rate limited")) });
    s.join("a", true);
    s.join("b");
    s.send("a", { t: "start", theme: "food" });
    await s.flush();
    expect(s.last("a", "error").code).toBe("build_failed");
    expect(s.last("b", "lobby")).toBeTruthy();
    s.send("a", { t: "start", theme: "food" }); // can try again
    expect(s.last("a", "building")).toBeTruthy();
  });

  it("rejects joins once the race has started", async () => {
    const s = lobby3();
    await startGame(s);
    expect(s.join("z")?.code).toBe("in_progress");
  });
});

describe("a round", () => {
  it("goes when everyone is ready, with a shared start time", async () => {
    const s = lobby3();
    await startGame(s, ["a", "b"]);
    expect(s.msgs("a", "go")).toHaveLength(0); // c not ready yet
    s.send("c", { t: "ready" });
    const go = s.last("a", "go");
    expect(go.startAt).toBe(s.now() + FIRST);
    expect(go.previewMs).toBe(previewMsFor(30));
    expect(s.last("c", "go").startAt).toBe(go.startAt);
  });

  it("goes anyway after the prepare timeout", async () => {
    const s = lobby3();
    await startGame(s, ["a"]);
    s.advance(PREPARE_TIMEOUT_MS + 1);
    expect(s.msgs("b", "go")).toHaveLength(1);
  });

  it("ignores taps before the start time", async () => {
    const s = lobby3();
    await startGame(s);
    s.send("a", { t: "tap", index: TARGET(0) });
    expect(s.msgs("a", "tapped")).toHaveLength(0);
  });

  it("previews the images before round 1 only, scaled to the feed size", async () => {
    expect(previewMsFor(5)).toBe(10_000);
    expect(previewMsFor(30)).toBe(14_400);
    expect(previewMsFor(100)).toBe(24_000);
    const s = lobby3();
    await startGame(s);
    s.advance(FIRST + 1000);
    for (const id of ["a", "b", "c"]) s.send(id, { t: "tap", index: TARGET(0) });
    s.advance(BETWEEN_MS);
    for (const id of ["a", "b", "c"]) s.send(id, { t: "ready" });
    expect(s.last("a", "go")).toMatchObject({ index: 1, previewMs: 0 });
  });

  it("scores a correct tap from server time", async () => {
    const s = lobby3();
    await startGame(s);
    s.advance(FIRST + 3000);
    s.send("a", { t: "tap", index: TARGET(0) });
    const t = s.last("a", "tapped");
    expect(t).toMatchObject({ correct: true, foundMs: 3000 });
    expect(s.last("b", "progress").players.find((p: any) => p.id === "a").foundMs).toBe(3000);
  });

  it("keeps the hint back until asked, then takes 25% off that player's round", async () => {
    const s = lobby3();
    await startGame(s);
    expect(JSON.stringify(s.last("a", "prepare"))).not.toContain("Desc");
    expect(s.last("a", "prepare").target.hasHint).toBe(true);
    s.advance(FIRST + 2000);
    s.send("a", { t: "hint" });
    expect(s.last("a", "hint").text).toMatch(/^Desc /);
    expect(s.msgs("b", "hint")).toHaveLength(0);
    s.send("a", { t: "tap", index: TARGET(0) });
    s.send("b", { t: "tap", index: TARGET(0) });
    s.advance(31_000); // c never answers, so the round ends on the clock
    const end = s.last("a", "round_end");
    const pa = end.results.find((r: any) => r.id === "a");
    const pb = end.results.find((r: any) => r.id === "b");
    expect(pa).toMatchObject({ points: 700, hinted: true }); // 933 * 0.75
    expect(pb.points).toBe(933);
  });

  it("ignores a hint request outside a running round", async () => {
    const s = lobby3();
    s.send("a", { t: "hint" });
    expect(s.msgs("a", "hint")).toHaveLength(0);
  });

  it("charges 5 s per wrong tap and ignores repeats of the same card", async () => {
    const s = lobby3();
    await startGame(s);
    s.advance(FIRST + 1000);
    s.send("a", { t: "tap", index: 0 });
    s.send("a", { t: "tap", index: 0 }); // repeat ignored
    s.send("a", { t: "tap", index: 1 });
    expect(s.msgs("a", "tapped")).toHaveLength(2);
    expect(s.last("a", "tapped")).toMatchObject({ correct: false, penaltyMs: 10_000 });
    s.advance(1000);
    s.send("a", { t: "tap", index: TARGET(0) });
    expect(s.last("a", "tapped").foundMs).toBe(2000 + 10_000);
  });

  it("does not let progress messages leak which card others tapped", async () => {
    const s = lobby3();
    await startGame(s);
    s.advance(FIRST + 500);
    s.send("a", { t: "tap", index: 7 });
    expect(JSON.stringify(s.last("b", "progress"))).not.toContain('"card"');
    expect(s.msgs("b", "tapped")).toHaveLength(0);
  });

  it("rejects out-of-range or non-integer taps", async () => {
    const s = lobby3();
    await startGame(s);
    s.advance(FIRST + 10);
    s.send("a", { t: "tap", index: 30 });
    s.send("a", { t: "tap", index: -1 });
    s.send("a", { t: "tap", index: 1.5 });
    s.send("a", { t: "tap", index: "3" as unknown as number });
    expect(s.msgs("a", "tapped")).toHaveLength(0);
  });

  it("ends early when everyone has found it, and scores and reveals", async () => {
    const s = lobby3();
    await startGame(s);
    s.advance(FIRST + 3000);
    s.send("a", { t: "tap", index: TARGET(0) }); // 3.0 s -> 900
    s.advance(3000);
    s.send("b", { t: "tap", index: TARGET(0) }); // 6.0 s -> 800
    expect(s.msgs("a", "round_end")).toHaveLength(0);
    s.advance(3000);
    s.send("c", { t: "tap", index: TARGET(0) }); // 9.0 s -> 700
    const end = s.last("a", "round_end");
    expect(end.targetIndex).toBe(3);
    expect(end.results.map((r: any) => r.points)).toEqual([900, 800, 700]);
    expect(end.players.map((p: any) => p.total)).toEqual([900, 800, 700]);
    expect(end.feed).toBeUndefined(); // only this round's answer is revealed
    expect(end.target.fileName).toBe("F3.jpg");
  });

  it("ends at the 30 s limit with 0 points for anyone who has not found it", async () => {
    const s = lobby3();
    await startGame(s);
    s.advance(FIRST + 2000);
    s.send("a", { t: "tap", index: TARGET(0) });
    s.advance(40_000);
    const end = s.last("b", "round_end");
    expect(end.results.find((r: any) => r.id === "a").points).toBe(933);
    expect(end.results.find((r: any) => r.id === "b")).toMatchObject({ found: false, points: 0 });
  });

  it("a wrong-tap penalty can push a late find to 0 points", async () => {
    const s = lobby3();
    await startGame(s);
    s.advance(FIRST + 100);
    s.send("a", { t: "tap", index: 0 }); // +5 s
    s.advance(28_000);
    s.send("a", { t: "tap", index: TARGET(0) }); // 28.0 + 5.0 = 33 s -> out
    expect(s.last("a", "progress").players.find((p: any) => p.id === "a").out).toBe(true);
  });

  it("does not wait for players who disconnect", async () => {
    const s = lobby3();
    await startGame(s);
    s.advance(FIRST + 1000);
    s.send("a", { t: "tap", index: TARGET(0) });
    s.send("b", { t: "tap", index: TARGET(0) });
    s.engine.disconnect("c");
    const end = s.last("a", "round_end");
    expect(end.results.find((r: any) => r.id === "c").found).toBe(false);
    expect(end.players.find((p: any) => p.id === "c").connected).toBe(false);
  });

  it("a reconnecting player is brought back into the current round", async () => {
    const s = lobby3();
    await startGame(s);
    s.advance(FIRST + 1000);
    s.engine.disconnect("b");
    const before = s.msgs("b").length;
    expect(s.join("b")).toBeNull();
    const got = s.msgs("b").slice(before).map((m) => m.t);
    expect(got).toEqual(["welcome", "prepare", "go", "progress"]);
  });
});

describe("shared feed", () => {
  it("shows the same images in the same order every round, and greys out past answers", async () => {
    const s = lobby3();
    s.send("a", { t: "start", theme: "food" });
    await s.flush();
    const first = s.last("a", "prepare");
    expect(first.done).toEqual([]);
    for (const id of ["a", "b", "c"]) s.send(id, { t: "ready" });
    s.advance(FIRST + 1000);
    for (const id of ["a", "b", "c"]) s.send(id, { t: "tap", index: TARGET(0) });
    s.advance(BETWEEN_MS);
    const second = s.last("a", "prepare");
    expect(second.index).toBe(1);
    expect(second.feed).toEqual(first.feed);
    expect(second.done).toEqual([TARGET(0)]);
    expect(second.target.title).toBe("Item 4");
  });

  it("ignores taps on an earlier answer: no penalty, no effect", async () => {
    const s = lobby3();
    s.send("a", { t: "start", theme: "food" });
    await s.flush();
    for (const id of ["a", "b", "c"]) s.send(id, { t: "ready" });
    s.advance(FIRST + 1000);
    for (const id of ["a", "b", "c"]) s.send(id, { t: "tap", index: TARGET(0) });
    s.advance(BETWEEN_MS);
    for (const id of ["a", "b", "c"]) s.send(id, { t: "ready" });
    s.advance(GO_DELAY_MS + 1000); // later rounds have no preview
    s.send("a", { t: "tap", index: TARGET(0) }); // round 1's answer
    expect(s.msgs("a", "tapped").filter((m: any) => m.index === 1)).toHaveLength(0);
    s.send("a", { t: "tap", index: TARGET(1) });
    expect(s.last("a", "tapped")).toMatchObject({ correct: true, penaltyMs: 0 });
  });
});

describe("whole game", () => {
  it("plays 5 rounds, then shows final standings and can go again", async () => {
    const s = lobby3();
    s.send("a", { t: "start", theme: "food" });
    await s.flush();
    for (let r = 0; r < 5; r++) {
      expect(s.last("a", "prepare").index).toBe(r);
      for (const id of ["a", "b", "c"]) s.send(id, { t: "ready" });
      s.advance((r === 0 ? FIRST : GO_DELAY_MS) + 1000);
      for (const id of ["a", "b", "c"]) s.send(id, { t: "tap", index: TARGET(r) });
      expect(s.last("a", "round_end").index).toBe(r);
      s.advance(BETWEEN_MS);
    }
    const fin = s.last("a", "final");
    expect(fin.feed).toHaveLength(30); // everything is revealed once the race is over
    expect(fin.feed[0].thumbUrl).toContain("upload.wikimedia.org"); // so the results can show each photo
    expect(fin.players.every((p: any) => p.total === 5 * 967)).toBe(true);

    s.send("b", { t: "again" });
    expect(s.last("b", "error").code).toBe("not_host");
    s.send("a", { t: "again" });
    // Same people, back in the lobby with their scores cleared; the host starts the next race.
    const lobby = s.last("c", "lobby");
    expect(lobby.players.map((p: any) => p.nickname)).toEqual(["A", "B", "C"]);
    expect(lobby.players.every((p: any) => p.total === 0)).toBe(true);
    s.send("a", { t: "start", theme: "food", mode: "normal" });
    expect(s.last("c", "building")).toMatchObject({ theme: "food", mode: "normal" });
    await s.flush();
    expect(s.last("c", "prepare").index).toBe(0);
  });

  it("play again with too few players left goes back to the lobby", async () => {
    const s = lobby3();
    s.send("a", { t: "start", theme: "food" });
    await s.flush();
    for (let r = 0; r < 5; r++) {
      for (const id of ["a", "b", "c"]) s.send(id, { t: "ready" });
      s.advance((r === 0 ? FIRST : GO_DELAY_MS) + 1000);
      for (const id of ["a", "b", "c"]) s.send(id, { t: "tap", index: TARGET(r) });
      s.advance(BETWEEN_MS);
    }
    s.engine.disconnect("b");
    s.engine.disconnect("c");
    s.send("a", { t: "again" });
    const l = s.last("a", "lobby");
    expect(l.players.map((p: any) => p.id)).toEqual(["a"]);
    expect(l.players.every((p: any) => p.total === 0)).toBe(true);
  });

  it("promotes a new host if the host leaves mid-game", async () => {
    const s = lobby3();
    await startGame(s);
    s.engine.disconnect("a");
    s.advance(FIRST + 1000);
    s.send("b", { t: "tap", index: TARGET(0) });
    s.send("c", { t: "tap", index: TARGET(0) });
    expect(s.last("b", "round_end").players.find((p: any) => p.id === "b").host).toBe(true);
  });

  it("keeps a dropped lobby player's seat for a while, then frees it", () => {
    const s = lobby3();
    s.engine.disconnect("a"); // connection lost, e.g. switching to a messaging app
    let l = s.last("b", "lobby");
    expect(l.players.map((p: any) => [p.id, p.connected])).toEqual([["a", false], ["b", true], ["c", true]]);
    expect(l.players.find((p: any) => p.id === "b").host).toBe(true); // host moves to someone present
    s.engine.connect("a", "Ann", false); // back again: same seat
    l = s.last("b", "lobby");
    expect(l.players.map((p: any) => p.connected)).toEqual([true, true, true]);
    s.engine.disconnect("c");
    s.advance(AWAY_MS + 1);
    expect(s.last("b", "lobby").players.map((p: any) => p.id)).toEqual(["a", "b"]);
  });

  it("saves and restores a lobby so a host who left to send the invite can return", () => {
    const s = setup();
    s.engine.connect("a", "Ann", true);
    s.engine.disconnect("a"); // switched to a messaging app: the socket dropped
    const snap = s.engine.snapshot()!;
    expect(snap).toEqual({ hostId: "a", players: [{ id: "a", nickname: "Ann" }] });
    const fresh = setup(); // a new Durable Object instance after eviction
    fresh.engine.restore(snap);
    expect(fresh.engine.connect("a", "Ann", false)).toBeNull(); // rejoin, not "not_found"
    const me = fresh.last("a", "lobby").players.find((p: any) => p.id === "a");
    expect(me).toMatchObject({ connected: true, host: true });
  });

  it("frees the code when everyone in a restored lobby times out", () => {
    const s = setup();
    s.engine.restore({ hostId: "a", players: [{ id: "a", nickname: "Ann" }] });
    s.advance(AWAY_MS + 1);
    expect(s.engine.initialized).toBe(false);
    expect(s.engine.connect("z", "Zed", true)).toBeNull();
  });

  it("does not snapshot a race in progress", async () => {
    const s = lobby3();
    await startGame(s);
    expect(s.engine.snapshot()).toBeNull();
  });

  it("drops a deliberate leaver at once and promotes the host", () => {
    const s = lobby3();
    s.engine.disconnect("a", true);
    const l = s.last("b", "lobby");
    expect(l.players.map((p: any) => p.id)).toEqual(["b", "c"]);
    expect(l.players[0].host).toBe(true);
  });

  it("stops everything after dispose", async () => {
    const s = lobby3();
    await startGame(s);
    s.engine.dispose();
    const n = s.msgs("a").length;
    s.advance(60_000);
    expect(s.msgs("a")).toHaveLength(n);
  });
});

describe("grid style", () => {
  /** Five boards of 6 pictures; in round r the target sits at board position (r + 1) % 6. */
  function gridMatch() {
    return {
      theme: "food",
      mode: "normal",
      feed: Array.from({ length: 30 }, (_, i) => cand(i)),
      rounds: Array.from({ length: 5 }, (_, r) => ({
        target: cand(r * 6 + ((r + 1) % 6)),
        options: Array.from({ length: 6 }, (_, k) => cand(r * 6 + k)),
        targetIndex: (r + 1) % 6,
      })),
    } as never;
  }
  const GT = (r: number) => (r + 1) % 6;
  const built: string[] = [];

  async function gridGame() {
    const s = setup({
      build: async (_t?: string, _m?: string, style?: string) => {
        built.push(String(style));
        return gridMatch();
      },
    } as never);
    s.join("a", true);
    s.join("b");
    s.send("a", { t: "start", theme: "food", mode: "normal", style: "grid" });
    await s.flush();
    for (const id of ["a", "b"]) s.send(id, { t: "ready" });
    return s;
  }

  it("rejects an unknown style and passes the style to the builder", async () => {
    const s = setup();
    s.join("a", true);
    s.join("b");
    s.send("a", { t: "start", theme: "food", style: "spiral" as never });
    expect(s.last("a", "error").code).toBe("bad_style");
    const g = await gridGame();
    expect(built).toContain("grid");
    expect(g.last("a", "building").style).toBe("grid");
  });

  it("sends each round's own board, nothing greyed out, and no preview", async () => {
    const s = await gridGame();
    const p = s.last("a", "prepare");
    expect(p).toMatchObject({ style: "grid", done: [] });
    expect(p.feed).toHaveLength(6);
    expect(p.dims).toHaveLength(6); // sizes for the collage layout
    expect(p.dims[0]).toEqual([400, 400]);
    expect(s.last("a", "go").previewMs).toBe(0);
    s.advance(GO_DELAY_MS + 1000);
    s.send("a", { t: "tap", index: GT(0) });
    s.send("b", { t: "tap", index: GT(0) });
    s.advance(8000); // round ends once everyone is done, then the next board arrives
    const next = s.last("a", "prepare");
    expect(next.index).toBe(1);
    expect(next.feed[0]).toBe("https://upload.wikimedia.org/6.jpg"); // board 2 starts at picture 6
  });

  it("takes 25% per miss, scores by time too, and four misses put you out", async () => {
    const s = await gridGame();
    s.advance(GO_DELAY_MS + 1000); // inside the first second: full time points
    const wrong = [0, 1, 2, 3, 4, 5].filter((i) => i !== GT(0));
    s.send("a", { t: "tap", index: wrong[0] });
    expect(s.last("a", "tapped")).toMatchObject({ correct: false, penaltyMs: 0 });
    s.send("a", { t: "tap", index: GT(0) });
    for (const i of wrong.slice(0, 4)) s.send("b", { t: "tap", index: i });
    expect((s.msgs("b", "tapped").slice(-1)[0] as any).out).toBe(true);
    s.send("b", { t: "tap", index: GT(0) }); // already out: ignored
    expect(s.last("a", "round_end")).toBeTruthy();
    const end = s.last("a", "round_end");
    expect(end.results.find((r: any) => r.id === "a")).toMatchObject({ found: true, points: 750, wrong: 1 });
    expect(end.results.find((r: any) => r.id === "b")).toMatchObject({ found: false, points: 0, wrong: 4 });
  });
});

describe("grid style timing", () => {
  it("scores less the longer a correct tap takes", async () => {
    const mk = () => ({
      theme: "food",
      mode: "normal",
      feed: Array.from({ length: 12 }, (_, i) => cand(i)),
      rounds: Array.from({ length: 5 }, (_, r) => ({
        target: cand(r),
        options: Array.from({ length: 6 }, (_, k) => cand(k)),
        targetIndex: 2,
      })),
    }) as never;
    const s = setup({ build: async () => mk() } as never);
    s.join("a", true);
    s.join("b");
    s.send("a", { t: "start", theme: "food", style: "grid" });
    await s.flush();
    for (const id of ["a", "b"]) s.send(id, { t: "ready" });
    s.advance(GO_DELAY_MS + 15_500);
    s.send("a", { t: "tap", index: 2 }); // 15.5 s: halfway down
    s.send("b", { t: "tap", index: 2 });
    const end = s.last("a", "round_end");
    expect(end.results.map((r: any) => r.points)).toEqual([500, 500]);
  });
});

describe("play again with a different theme", () => {
  it("the same players can start a race with another theme and style from the lobby", async () => {
    const s = lobby3();
    s.send("a", { t: "start", theme: "food" });
    await s.flush();
    for (let r = 0; r < 5; r++) {
      for (const id of ["a", "b", "c"]) s.send(id, { t: "ready" });
      s.advance((r === 0 ? FIRST : GO_DELAY_MS) + 1000);
      for (const id of ["a", "b", "c"]) s.send(id, { t: "tap", index: TARGET(r) });
      s.advance(BETWEEN_MS);
    }
    s.send("a", { t: "again" });
    s.send("a", { t: "start", theme: "space", mode: "normal", style: "grid" });
    expect(s.last("c", "building")).toMatchObject({ theme: "space", style: "grid" });
  });
});
