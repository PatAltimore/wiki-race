import { escapeHtml, isCustomTheme } from "../wiki/custom";
import { getClient, themeLabel, type ThemeId } from "../wiki/api";
import { pickTheme } from "./picker";
import { getMode, type Mode } from "../game/levels";
import { awardXp, type XpGain } from "../game/progress";
import { xpGainBox } from "./xp";
import { showReveal } from "./reveal";
import { correctFeedback, wrongFeedback } from "../feedback";
import { renderShareButton } from "./share";
import { buildMatch, roundView, type Match, type RoundResult } from "../game/match";
import {
  ROUND_LIMIT_MS,
  WRONG_PENALTY_MS,
  scoreForTime,
} from "../game/scoring";

/** How many images must finish loading before the clock starts. */
const PRELOAD_COUNT = 8;
/** Start the clock anyway after this long, so one slow image cannot stall a round. */
const PRELOAD_TIMEOUT_MS = 6000;

export type FinishFn = (match: Match, results: RoundResult[]) => void;

export { pickTheme };

export function renderPlay(root: HTMLElement): void {
  pickTheme(root, "Pick a theme", "#/", (theme, mode) =>
    buildAndRun(root, theme, mode, "#/play", (match, results) => {
      const points = results.reduce((s, r) => s + r.points, 0);
      showSummary(root, match, results, awardXp(match.theme, match.mode, points));
    }),
  );
}

/** Fetch images, build a match, play all rounds, then call onFinish. */
export function buildAndRun(
  root: HTMLElement,
  theme: ThemeId,
  mode: Mode,
  backHref: string,
  onFinish: FinishFn,
): Promise<void> {
  return startMatch(root, theme, mode, backHref, onFinish);
}

/** Play an already-built match (e.g. loaded from a challenge). */
export function runMatch(root: HTMLElement, match: Match, onFinish: FinishFn): void {
  playRound(root, match, 0, [], onFinish);
}

async function startMatch(
  root: HTMLElement,
  theme: ThemeId,
  mode: Mode,
  backHref: string,
  onFinish: FinishFn,
): Promise<void> {
  root.innerHTML = `
    <main class="screen center">
      <h1>Building match…</h1>
      <p class="note">Fetching ${escapeHtml(themeLabel(theme))} images from Wikipedia. This takes a few seconds.</p>
    </main>
  `;
  try {
    // Custom categories can be small, so they only need to fill the feed.
    const spare = mode.lookalikes || isCustomTheme(theme) ? 0 : 10;
    const pool = await getClient().fetchPool(theme, mode.feedSize + spare, mode.lookalikes);
    if (!root.querySelector(".center")) return; // user navigated away
    const match = buildMatch(theme, pool, Math.random, mode.id);
    playRound(root, match, 0, [], onFinish);
  } catch (err) {
    if (!root.querySelector(".center")) return;
    root.innerHTML = `
      <main class="screen center">
        <h1>Couldn't build a match</h1>
        <p class="note"></p>
        <button class="btn primary" id="retry">Try again</button>
        <a class="btn ghost" href="${backHref}">Pick another theme</a>
      </main>
    `;
    root.querySelector(".note")!.textContent = err instanceof Error ? err.message : String(err);
    root.querySelector("#retry")!.addEventListener("click", () => startMatch(root, theme, mode, backHref, onFinish));
  }
}

function playRound(
  root: HTMLElement,
  match: Match,
  index: number,
  results: RoundResult[],
  onFinish: FinishFn,
): void {
  const round = roundView(match, index);
  root.innerHTML = `
    <div class="round">
      <header class="target-bar">
        <div class="target-main">
          <span class="round-no"></span>
          <strong class="target-title"></strong>
        </div>
        <div class="target-side">
          <button class="hint-btn" type="button">Hint</button>
          <span class="timer">0.0</span>
        </div>
        <p class="hint" hidden></p>
      </header>
      <div class="feed"></div>
      <div class="overlay loading"><p>Loading images…</p></div>
    </div>
  `;
  const el = root.querySelector<HTMLElement>(".round")!;
  el.querySelector(".round-no")!.textContent = `Round ${index + 1}/${match.rounds.length} · Find:`;
  el.querySelector(".target-title")!.textContent = round.target.title;

  const hintBtn = el.querySelector<HTMLButtonElement>(".hint-btn")!;
  const hintEl = el.querySelector<HTMLElement>(".hint")!;
  if (round.target.description) {
    hintEl.textContent = round.target.description;
    hintBtn.addEventListener("click", () => {
      hintEl.hidden = !hintEl.hidden;
    });
  } else {
    hintBtn.hidden = true;
  }

  const timerEl = el.querySelector<HTMLElement>(".timer")!;
  const mode = getMode(match.mode);
  const preloadCount = PRELOAD_COUNT * mode.columns;
  const feed = el.querySelector<HTMLElement>(".feed")!;
  feed.classList.add(`cols-${mode.columns}`);
  const loading = el.querySelector<HTMLElement>(".loading")!;

  let started = false;
  let ended = false;
  let startAt = 0;
  let penaltyMs = 0;
  let wrongTaps = 0;
  const elapsed = () => performance.now() - startAt + penaltyMs;

  const finish = (found: boolean) => {
    if (ended) return;
    ended = true;
    const timeMs = Math.min(elapsed(), ROUND_LIMIT_MS);
    const points = found ? scoreForTime(timeMs) : 0;
    timerEl.textContent = (timeMs / 1000).toFixed(1);
    feed.classList.add("done");
    const result: RoundResult = { title: round.target.title, found, timeMs, wrongTaps, points };
    showRoundEnd(root, el, match, index, [...results, result], onFinish);
  };

  const tick = () => {
    if (ended || !root.contains(el)) return; // finished, or user left the screen
    const e = elapsed();
    timerEl.textContent = (Math.min(e, ROUND_LIMIT_MS) / 1000).toFixed(1);
    if (e >= ROUND_LIMIT_MS) return finish(false);
    requestAnimationFrame(tick);
  };

  const startClock = () => {
    if (started || !root.contains(el)) return;
    started = true;
    loading.remove();
    startAt = performance.now();
    requestAnimationFrame(tick);
  };

  // Build the feed. The first PRELOAD_COUNT images load eagerly and gate the clock.
  let settled = 0;
  const onSettled = () => {
    if (++settled >= preloadCount) startClock();
  };
  round.feed.forEach((c, i) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "card";
    const img = document.createElement("img");
    img.alt = ""; // no captions during the round, by design
    img.draggable = false;
    img.decoding = "async";
    img.addEventListener("load", () => card.classList.add("loaded"), { once: true });
    if (i < preloadCount) {
      img.addEventListener("load", onSettled, { once: true });
      img.addEventListener("error", onSettled, { once: true });
    } else {
      img.loading = "lazy";
    }
    img.src = c.thumbUrl;
    card.append(img);
    // Earlier answers: greyed out and not tappable, so players can rule them out.
    if (round.done.includes(i)) {
      card.classList.add("used");
      card.disabled = true;
      card.setAttribute("aria-label", "Already an answer");
    }
    card.addEventListener("click", () => {
      if (!started || ended || card.disabled) return;
      if (i === round.targetIndex) {
        card.classList.add("correct");
        correctFeedback();
        finish(true);
      } else if (!card.classList.contains("wrong")) {
        card.classList.add("wrong", "shake");
        wrongTaps++;
        penaltyMs += WRONG_PENALTY_MS;
        wrongFeedback();
        timerEl.classList.add("penalty");
        setTimeout(() => timerEl.classList.remove("penalty"), 400);
      }
    });
    feed.append(card);
  });
  setTimeout(startClock, PRELOAD_TIMEOUT_MS);
}

function showRoundEnd(
  root: HTMLElement,
  el: HTMLElement,
  match: Match,
  index: number,
  results: RoundResult[],
  onFinish: FinishFn,
): void {
  const last = results[results.length - 1];
  const isLast = index === match.rounds.length - 1;
  // Reveal the target even if the player ran out of time.
  const cards = el.querySelectorAll(".card");
  cards[match.rounds[index].targetIndex]?.classList.add("correct");

  const panel = document.createElement("div");
  panel.className = "overlay end";
  panel.innerHTML = `
    <div class="panel">
      <h2></h2>
      <p class="points"></p>
      <p class="note"></p>
      <button class="btn primary reveal-btn" type="button">See the answer</button>
      <button class="btn ghost next-btn" type="button"></button>
    </div>
  `;
  panel.querySelector("h2")!.textContent = last.found ? "Found it!" : "Time's up";
  panel.querySelector(".points")!.textContent = `+${last.points}`;
  panel.querySelector(".note")!.textContent =
    `${last.title} · ${(last.timeMs / 1000).toFixed(1)}s` +
    (last.wrongTaps ? ` · ${last.wrongTaps} wrong (+${(last.wrongTaps * WRONG_PENALTY_MS) / 1000}s)` : "");
  const goNext = () =>
    isLast ? onFinish(match, results) : playRound(root, match, index + 1, results, onFinish);
  const nextLabel = isLast ? "See results" : "Next round";
  panel.querySelector(".next-btn")!.textContent = nextLabel;
  panel.querySelector(".next-btn")!.addEventListener("click", goNext);
  panel.querySelector(".reveal-btn")!.addEventListener("click", () =>
    showReveal(el, roundView(match, index), nextLabel, goNext),
  );
  el.append(panel);
}

function showSummary(root: HTMLElement, match: Match, results: RoundResult[], gain?: XpGain): void {
  const total = results.reduce((s, r) => s + r.points, 0);
  root.innerHTML = `
    <main class="screen">
      <h1>Match over</h1>
      <p class="points big"></p>
      <ol class="results"></ol>
      <div id="share-slot"></div>
      <a class="btn primary" href="#/play">Play again</a>
      <a class="btn ghost" href="#/">Home</a>
    </main>
  `;
  root.querySelector(".points")!.textContent = `${total} points · ${themeLabel(match.theme)}`;
  renderShareButton(root.querySelector("#share-slot")!, {
    heading: "Wiki Race",
    subtitle: `${themeLabel(match.theme)} · ${getMode(match.mode).label}`,
    lines: [{ name: "You", total, results }],
  });
  root.querySelector("#share-slot")!.after(creditsList(match));
  if (gain) root.querySelector(".points")!.after(xpGainBox(gain));
  const ol = root.querySelector(".results")!;
  for (const r of results) {
    const li = document.createElement("li");
    li.textContent = `${r.title}: ${r.found ? `${(r.timeMs / 1000).toFixed(1)}s` : "missed"} — ${r.points}`;
    ol.append(li);
  }
}

/** Every image in the match with links to its article and Commons file page. */
function creditsList(match: Match): HTMLElement {
  const det = document.createElement("details");
  const sum = document.createElement("summary");
  sum.textContent = "All images in this match";
  const ul = document.createElement("ul");
  ul.className = "credits";
  for (const c of match.feed) {
    const li = document.createElement("li");
    const a = document.createElement("a");
    a.href = `https://en.wikipedia.org/wiki/${encodeURIComponent(c.title.replace(/ /g, "_"))}`;
    a.textContent = c.title;
    const f = document.createElement("a");
    f.href = `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(c.fileName.replace(/ /g, "_"))}`;
    f.textContent = " (image)";
    for (const x of [a, f]) {
      x.target = "_blank";
      x.rel = "noopener";
    }
    li.append(a, f);
    ul.append(li);
  }
  det.append(sum, ul);
  return det;
}
