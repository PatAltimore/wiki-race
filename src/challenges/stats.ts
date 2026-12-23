import type { Challenge, PlayerRecord } from "./model";

export type Result = "win" | "loss" | "tie";

/** A finished challenge seen from one player's side. */
export interface Game {
  code: string;
  at: number;
  theme: string;
  me: PlayerRecord;
  them: PlayerRecord;
  result: Result;
}

/** Finished challenges involving `uid`, oldest first. Unfinished ones are skipped. */
export function toGames(challenges: Challenge[], uid: string): Game[] {
  const seen = new Set<string>();
  const games: Game[] = [];
  for (const c of challenges) {
    if (!c.opponent || seen.has(c.code)) continue;
    let me: PlayerRecord, them: PlayerRecord;
    if (c.challenger.uid === uid) [me, them] = [c.challenger, c.opponent];
    else if (c.opponent.uid === uid) [me, them] = [c.opponent, c.challenger];
    else continue;
    seen.add(c.code);
    games.push({
      code: c.code,
      at: c.createdAt,
      theme: c.theme,
      me,
      them,
      result: me.total === them.total ? "tie" : me.total > them.total ? "win" : "loss",
    });
  }
  return games.sort((a, b) => a.at - b.at);
}

/** Wins in a row ending at the most recent game (a tie or loss ends it), and the best run. */
export function streaks(games: readonly Game[]): { current: number; best: number } {
  let run = 0;
  let best = 0;
  for (const g of games) {
    run = g.result === "win" ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return { current: run, best };
}

export interface FriendSummary {
  uid: string;
  /** Their most recent nickname. */
  nickname: string;
  played: number;
  wins: number;
  losses: number;
  ties: number;
  /** Your current win streak against them. */
  streak: number;
  bestStreak: number;
  lastAt: number;
}

/** One row per opponent, most recently played first. */
export function friendSummaries(games: readonly Game[]): FriendSummary[] {
  const byUid = new Map<string, Game[]>();
  for (const g of games) {
    const list = byUid.get(g.them.uid) ?? [];
    list.push(g);
    byUid.set(g.them.uid, list);
  }
  const out: FriendSummary[] = [];
  for (const [uid, list] of byUid) {
    const s = streaks(list); // list is already oldest-first
    const last = list[list.length - 1];
    out.push({
      uid,
      nickname: last.them.nickname,
      played: list.length,
      wins: list.filter((g) => g.result === "win").length,
      losses: list.filter((g) => g.result === "loss").length,
      ties: list.filter((g) => g.result === "tie").length,
      streak: s.current,
      bestStreak: s.best,
      lastAt: last.at,
    });
  }
  return out.sort((a, b) => b.lastAt - a.lastAt);
}

export interface ThemeStat {
  theme: string;
  games: number;
  /** Average points per round. */
  avgPoints: number;
}

export interface Stats {
  played: number;
  wins: number;
  losses: number;
  ties: number;
  /** 0..1, or null with no games. */
  winRate: number | null;
  currentStreak: number;
  bestStreak: number;
  /** Mean time over rounds you found (includes wrong-tap penalties), ms. */
  avgFindMs: number | null;
  /** Share of rounds found before time ran out, 0..1. */
  accuracy: number | null;
  avgPoints: number | null;
  themes: ThemeStat[];
  bestTheme: ThemeStat | null;
}

export function computeStats(games: readonly Game[]): Stats {
  const rounds = games.flatMap((g) => g.me.results);
  const found = rounds.filter((r) => r.found);
  const st = streaks(games);

  const byTheme = new Map<string, { games: number; points: number; rounds: number }>();
  for (const g of games) {
    const t = byTheme.get(g.theme) ?? { games: 0, points: 0, rounds: 0 };
    t.games++;
    t.points += g.me.results.reduce((s, r) => s + r.points, 0);
    t.rounds += g.me.results.length;
    byTheme.set(g.theme, t);
  }
  const themes: ThemeStat[] = [...byTheme]
    .map(([theme, t]) => ({
      theme,
      games: t.games,
      avgPoints: t.rounds ? Math.round(t.points / t.rounds) : 0,
    }))
    .sort((a, b) => b.avgPoints - a.avgPoints || b.games - a.games);

  const wins = games.filter((g) => g.result === "win").length;
  const losses = games.filter((g) => g.result === "loss").length;
  return {
    played: games.length,
    wins,
    losses,
    ties: games.length - wins - losses,
    winRate: games.length ? wins / games.length : null,
    currentStreak: st.current,
    bestStreak: st.best,
    avgFindMs: found.length ? found.reduce((s, r) => s + r.timeMs, 0) / found.length : null,
    accuracy: rounds.length ? found.length / rounds.length : null,
    avgPoints: rounds.length ? rounds.reduce((s, r) => s + r.points, 0) / rounds.length : null,
    themes,
    bestTheme: themes[0] ?? null,
  };
}
