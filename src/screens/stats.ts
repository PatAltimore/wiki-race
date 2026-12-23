import { isFirebaseConfigured } from "../firebase/config";
import { listMine } from "../challenges/store";
import { computeStats, toGames, type Stats } from "../challenges/stats";
import { themeLabel, type ThemeId } from "../wiki/api";
import { tabsHtml } from "./nav";

const pct = (x: number | null) => (x === null ? "–" : `${Math.round(x * 100)}%`);
const secs = (ms: number | null) => (ms === null ? "–" : `${(ms / 1000).toFixed(1)}s`);

export function tiles(s: Stats): [string, string][] {
  return [
    ["Matches", String(s.played)],
    ["Win rate", pct(s.winRate)],
    ["Win streak", String(s.currentStreak)],
    ["Best streak", String(s.bestStreak)],
    ["Avg find time", secs(s.avgFindMs)],
    ["Rounds found", pct(s.accuracy)],
    ["Avg points", s.avgPoints === null ? "–" : String(Math.round(s.avgPoints))],
    [
      "Best theme",
      s.bestTheme ? themeLabel(s.bestTheme.theme as ThemeId) : "–",
    ],
  ];
}

function shell(root: HTMLElement, body: string): void {
  root.innerHTML = `<main class="screen inbox stats">${tabsHtml("stats")}${body}<a class="btn ghost" href="#/">Home</a></main>`;
}

export async function renderStats(root: HTMLElement): Promise<void> {
  if (!isFirebaseConfigured()) {
    shell(root, `<p class="note">Challenges aren't set up yet.</p>`);
    return;
  }
  shell(root, `<p class="note">Loading…</p>`);
  try {
    const { challenges, uid } = await listMine();
    if (!root.querySelector(".stats")) return;
    const s = computeStats(toGames(challenges, uid));
    shell(root, `<div id="body"></div>`);
    const body = root.querySelector("#body")!;
    if (!s.played) {
      body.innerHTML = `<p class="note">No finished challenges yet. Stats count matches against friends; solo practice isn't included.</p>
        <a class="btn primary" href="#/challenge">Challenge a friend</a>`;
      return;
    }
    const grid = document.createElement("div");
    grid.className = "tiles";
    for (const [label, value] of tiles(s)) {
      const t = document.createElement("div");
      t.className = "tile";
      const v = document.createElement("strong");
      v.textContent = value;
      const l = document.createElement("span");
      l.textContent = label;
      t.append(v, l);
      grid.append(t);
    }
    body.append(grid);

    const h = document.createElement("h2");
    h.textContent = "By theme";
    const table = document.createElement("table");
    table.className = "versus";
    table.innerHTML = `<thead><tr><th>Theme</th><th>Matches</th><th>Avg pts / round</th></tr></thead><tbody></tbody>`;
    for (const t of s.themes) {
      const tr = document.createElement("tr");
      const th = document.createElement("th");
      th.textContent = themeLabel(t.theme as ThemeId);
      const a = document.createElement("td");
      a.textContent = String(t.games);
      const b = document.createElement("td");
      b.textContent = String(t.avgPoints);
      tr.append(th, a, b);
      table.tBodies[0].append(tr);
    }
    const rec = document.createElement("p");
    rec.className = "note";
    rec.textContent = `Record ${s.wins}–${s.losses}${s.ties ? `–${s.ties}` : ""}. Find time includes wrong-tap penalties.`;
    body.append(h, table, rec);
  } catch (e) {
    shell(root, `<p class="note"></p>`);
    root.querySelector(".note")!.textContent = e instanceof Error ? e.message : String(e);
  }
}
