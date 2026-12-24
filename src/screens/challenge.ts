import { pickTheme, buildAndRun, runMatch } from "./play";
import { isFirebaseConfigured } from "../firebase/config";
import {
  challengeLink,
  cleanNickname,
  compare,
  totalPoints,
  loadNickname,
  loadPending,
  savePending,
  normalizeCode,
  saveNickname,
  type Challenge,
} from "../challenges/model";
import { renderShareButton } from "./share";
import { escapeHtml } from "../html";
import { xpGainBox } from "./xp";
import { awardXp, type XpGain } from "../game/progress";
import { getMode, type Mode } from "../game/levels";
import { createChallenge, loadChallenge, loadMatch, submitOpponent } from "../challenges/store";
import { themeLabel, type ThemeId } from "../wiki/api";
import type { Match, RoundResult } from "../game/match";

export function message(root: HTMLElement, title: string, note: string, backHref = "#/"): void {
  root.innerHTML = `
    <main class="screen center">
      <h1></h1>
      <p class="note"></p>
      <a class="btn" href="${backHref}">Back</a>
    </main>
  `;
  root.querySelector("h1")!.textContent = title;
  root.querySelector(".note")!.textContent = note;
}

function busy(root: HTMLElement, text: string): void {
  root.innerHTML = `<main class="screen center"><h1></h1></main>`;
  root.querySelector("h1")!.textContent = text;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function notConfigured(root: HTMLElement): void {
  message(
    root,
    "Challenges aren't set up yet",
    "Firebase hasn't been configured. Add your project's values to .env.local (see .env.example), then rebuild.",
  );
}

/** Ask for a nickname once; it is kept on this device. */
export function withNickname(root: HTMLElement, then: (nick: string) => void): void {
  const saved = cleanNickname(loadNickname());
  if (saved) return then(saved);
  root.innerHTML = `
    <main class="screen">
      <h1>Pick a nickname</h1>
      <p class="note">Your friend will see this next to your score.</p>
      <form class="menu">
        <input class="input" name="nick" maxlength="20" placeholder="Nickname" autocomplete="nickname" required />
        <button class="btn primary" type="submit">Continue</button>
      </form>
      <a class="btn ghost" href="#/">Back</a>
    </main>
  `;
  const form = root.querySelector("form")!;
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const nick = cleanNickname(String(new FormData(form).get("nick") ?? ""));
    if (!nick) return;
    saveNickname(nick);
    then(nick);
  });
}

// ---- #/challenge: create ----

export function renderChallengeStart(root: HTMLElement): void {
  if (!isFirebaseConfigured()) return notConfigured(root);
  withNickname(root, (nick) =>
    pickTheme(root, "Challenge a friend", "#/", (theme, mode) => createFlow(root, nick, theme, mode)),
  );
}

function createFlow(root: HTMLElement, nick: string, theme: ThemeId, mode: Mode, rematchOf?: string): void {
  buildAndRun(root, theme, mode, "#/challenge", async (match, results) => {
    busy(root, "Saving challenge…");
    const gain = awardXp(match.theme, match.mode, totalPoints(results));
    try {
      const c = await createChallenge(match, nick, results, rematchOf);
      showShare(root, c, gain);
    } catch (e) {
      message(root, "Couldn't save the challenge", errText(e));
    }
  });
}

function showShare(root: HTMLElement, c: Challenge, gain?: XpGain): void {
  const link = challengeLink(c.code);
  root.innerHTML = `
    <main class="screen">
      <h1>Challenge ready</h1>
      <p class="points big"></p>
      <p class="note">Your challenge is saved, but nothing has been sent yet. Send this link to your friend and they play the same 5 rounds.</p>
      <input class="input" readonly />
      <button class="btn primary" id="copy" type="button">Copy link</button>
      <button class="btn" id="share" type="button" hidden>Share link…</button>
      <a class="btn ghost" href="#/">Home</a>
    </main>
  `;
  root.querySelector(".points")!.textContent = `You scored ${c.challenger.total} · ${themeLabel(c.theme as ThemeId)}`;
  if (gain) root.querySelector(".points")!.after(xpGainBox(gain));
  const input = root.querySelector<HTMLInputElement>(".input")!;
  input.value = link;
  const copy = root.querySelector<HTMLButtonElement>("#copy")!;
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(link);
      copy.textContent = "Copied!";
    } catch {
      input.select();
      copy.textContent = "Select and copy the link above";
    }
  });
  if (typeof navigator.share === "function") {
    const share = root.querySelector<HTMLButtonElement>("#share")!;
    share.hidden = false;
    share.addEventListener("click", () =>
      navigator
        .share({ title: "Wiki Race", text: `Beat my ${c.challenger.total} on Wiki Race!`, url: link })
        .catch(() => {}),
    );
  }
}

// ---- #/c/CODE: open ----

export async function renderChallengeOpen(root: HTMLElement, rawCode: string): Promise<void> {
  if (!isFirebaseConfigured()) return notConfigured(root);
  const code = normalizeCode(rawCode);
  if (!code) return message(root, "Invalid challenge link", "That code doesn't look right.");
  busy(root, "Loading challenge…");
  let loaded;
  try {
    loaded = await loadChallenge(code);
  } catch (e) {
    return message(root, "Couldn't load the challenge", errText(e));
  }
  const { challenge: c, uid } = loaded;
  if (!root.querySelector(".center")) return; // navigated away
  if (!c) return message(root, "Challenge not found", `No challenge with code ${code}.`);

  if (c.opponent) return showResults(root, c, uid);
  if (c.challenger.uid === uid) return showWaiting(root, c);

  savePending([code, ...loadPending()]); // shows up in the inbox as waiting on you
  withNickname(root, (nick) => {
    root.innerHTML = `
      <main class="screen center">
        <h1></h1>
        <p class="note">5 rounds · ${escapeHtml(themeLabel(c.theme as ThemeId))} · ${getMode(c.mode).label}</p>
        <button class="btn primary" id="go" type="button">Start</button>
        <a class="btn ghost" href="#/">Back</a>
      </main>
    `;
    root.querySelector("h1")!.textContent = `${c.challenger.nickname} challenged you`;
    root.querySelector("#go")!.addEventListener("click", async () => {
      let match: Match;
      try {
        match = await loadMatch(c.code);
      } catch (e) {
        return message(root, "Couldn't load the match", errText(e));
      }
      runMatch(root, match, async (_m: Match, results: RoundResult[]) => {
        busy(root, "Saving your result…");
        try {
          const gain = awardXp(c.theme, match.mode, totalPoints(results));
          const done = await submitOpponent(c.code, nick, results);
          savePending(loadPending().filter((x) => x !== c.code));
          showResults(root, done, uid, gain);
        } catch (e) {
          message(root, "Couldn't save your result", errText(e));
        }
      });
    });
  });
}

function showWaiting(root: HTMLElement, c: Challenge): void {
  showShare(root, c);
  root.querySelector("h1")!.textContent = "Waiting for your friend";
}

function showResults(root: HTMLElement, c: Challenge, uid: string, gain?: XpGain): void {
  const o = c.opponent!;
  const cmp = compare(c.challenger, o);
  const mine = uid === c.challenger.uid ? "challenger" : uid === o.uid ? "opponent" : null;
  const verdict =
    cmp.winner === "tie"
      ? "It's a tie"
      : mine === null
        ? `${cmp.winner === "challenger" ? c.challenger.nickname : o.nickname} won`
        : cmp.winner === mine
          ? "You won!"
          : "You lost";

  root.innerHTML = `
    <main class="screen">
      <h1></h1>
      <p class="note"></p>
      <table class="versus">
        <thead><tr><th>Round</th><th class="c"></th><th class="o"></th></tr></thead>
        <tbody></tbody>
        <tfoot><tr><th>Total</th><th class="c"></th><th class="o"></th></tr></tfoot>
      </table>
      <div id="xp-slot"></div>
      <div id="share-slot"></div>
      <button class="btn primary" id="rematch" type="button" ${mine ? "" : "hidden"}>Rematch</button>
      <a class="btn ghost" href="#/">Home</a>
    </main>
  `;
  root.querySelector("h1")!.textContent = verdict;
  root.querySelector(".note")!.textContent = themeLabel(c.theme as ThemeId);
  root.querySelector("thead .c")!.textContent = c.challenger.nickname;
  root.querySelector("thead .o")!.textContent = o.nickname;
  root.querySelector("tfoot .c")!.textContent = String(c.challenger.total);
  root.querySelector("tfoot .o")!.textContent = String(o.total);
  const tbody = root.querySelector("tbody")!;
  const cell = (r: RoundResult, win: boolean) => {
    const td = document.createElement("td");
    td.textContent = r.found ? `${r.points} (${(r.timeMs / 1000).toFixed(1)}s)` : "missed";
    if (win) td.className = "win";
    return td;
  };
  for (const row of cmp.rows) {
    const tr = document.createElement("tr");
    const th = document.createElement("th");
    th.textContent = row.title;
    tr.append(th, cell(row.challenger, row.winner === "challenger"), cell(row.opponent, row.winner === "opponent"));
    tbody.append(tr);
  }
  (root.querySelector("tfoot .c") as HTMLElement).classList.toggle("win", cmp.winner === "challenger");
  (root.querySelector("tfoot .o") as HTMLElement).classList.toggle("win", cmp.winner === "opponent");

  if (gain) root.querySelector("#xp-slot")!.append(xpGainBox(gain));
  renderShareButton(root.querySelector("#share-slot")!, {
    heading: verdict,
    subtitle: themeLabel(c.theme as ThemeId),
    lines: [
      { name: c.challenger.nickname, total: c.challenger.total, results: c.challenger.results },
      { name: o.nickname, total: o.total, results: o.results },
    ],
    link: challengeLink(c.code),
  });

  // Rematch: whoever taps it builds a new match (same theme) and sends the next link,
  // so the player who went second last time now goes first.
  root.querySelector("#rematch")!.addEventListener("click", () =>
    withNickname(root, (nick) => createFlow(root, nick, c.theme as ThemeId, getMode(c.mode), c.code)),
  );
}
