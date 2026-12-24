import { escapeHtml } from "../html";
import { getClient, themeLabel, type ThemeId } from "../wiki/api";
import { pickTheme } from "./picker";
import { gridLayout, type Mode } from "../game/levels";
import { awardXp } from "../game/progress";
import { buildGridMatch, gridPoolNeeded, type GridMatch } from "../game/grid";
import type { RoundResult } from "../game/match";
import { GRID_MAX_MISSES, MAX_POINTS, ROUND_LIMIT_MS, gridValue, scoreForGrid } from "../game/scoring";
import { showReveal } from "./reveal";
import { mountCollage } from "./collage";
import { showSummary } from "./play";
import { correctFeedback, playMusic, stopMusic, wrongFeedback, winFeedback } from "../feedback";
import { confetti, countUp, flash, floatText, nudgeHint, paintTimer, rating, replay } from "../animate";

/** Start the round anyway after this long, so one slow image cannot stall it. */
const PRELOAD_TIMEOUT_MS = 6000;

/** Grid style: one screen of photos, no scrolling. Each miss costs 25%; four misses and you're out. */
export function renderPlayGrid(root: HTMLElement): void {
  stopMusic();
  pickTheme(root, "Pick a theme · Grid style", "#/", (theme, mode) => runGrid(root, theme, mode), "grid");
}

function runGrid(root: HTMLElement, theme: ThemeId, mode: Mode): void {
  void build(root, theme, mode, (match, results) => {
    const points = results.reduce((s, r) => s + r.points, 0);
    showSummary(root, match, results, awardXp(match.theme, match.mode, points), () => runGrid(root, theme, mode), {
      change: () => renderPlayGrid(root),
      styleLabel: "Grid style",
      line: (r) =>
        `${r.title}: ${
          r.found
            ? `${(r.timeMs / 1000).toFixed(1)}s${r.wrongTaps ? `, ${r.wrongTaps} wrong` : ""}`
            : r.wrongTaps >= GRID_MAX_MISSES
              ? "out"
              : "time's up"
        } — ${r.points}`,
    });
  });
}

type Finish = (match: GridMatch, results: RoundResult[]) => void;

async function build(root: HTMLElement, theme: ThemeId, mode: Mode, onFinish: Finish): Promise<void> {
  playMusic("scroll"); // while the match is being built
  root.innerHTML = `
    <main class="screen center">
      <h1>Building match…</h1>
      <p class="note">Fetching ${escapeHtml(themeLabel(theme))} images from Wikipedia. This takes a few seconds.</p>
    </main>
  `;
  try {
    const pool = await getClient().fetchPool(theme, Math.max(20, gridPoolNeeded(mode.id) + 5), mode.lookalikes);
    if (!root.querySelector(".center")) return; // user navigated away
    playRound(root, buildGridMatch(theme, pool, Math.random, mode.id), 0, [], onFinish);
  } catch (err) {
    if (!root.querySelector(".center")) return;
    stopMusic();
    root.innerHTML = `
      <main class="screen center">
        <h1>Couldn't build a match</h1>
        <p class="note"></p>
        <button class="btn primary" id="retry">Try again</button>
        <a class="btn ghost" href="#/play-grid">Pick another theme</a>
      </main>
    `;
    root.querySelector(".note")!.textContent = err instanceof Error ? err.message : String(err);
    root.querySelector("#retry")!.addEventListener("click", () => void build(root, theme, mode, onFinish));
  }
}

function playRound(root: HTMLElement, match: GridMatch, index: number, results: RoundResult[], onFinish: Finish): void {
  const round = match.rounds[index];
  const { cols, rows } = gridLayout(round.options.length);
  root.innerHTML = `
    <div class="round grid-round">
      <header class="target-bar">
        <div class="target-main">
          <span class="round-no"></span>
          <strong class="target-title"></strong>
        </div>
        <div class="target-side">
          <button class="hint-btn" type="button">Hint (−25%)</button>
          <span class="timer">0.0</span>
        </div>
        <p class="hint" hidden></p>
        <div class="hud">
          <span class="chip score">Score <b>0</b></span>
          <span class="chip worth">Worth <b></b></span>
          <span class="pips" title="Misses left before you're out"></span>
          <span class="dots"></span>
        </div>
        <div class="timebar-top"><div></div></div>
      </header>
      <div class="feed grid pre">
        <div class="grid-loading">Loading images…</div>
      </div>
    </div>
  `;
  const el = root.querySelector<HTMLElement>(".round")!;
  el.querySelector(".round-no")!.textContent = `Round ${index + 1}/${match.rounds.length} · Find:`;
  el.querySelector(".target-title")!.textContent = round.target.title;

  const prevTotal = results.reduce((s, r) => s + r.points, 0);
  const scoreB = el.querySelector<HTMLElement>(".score b")!;
  const worthB = el.querySelector<HTMLElement>(".worth b")!;
  const pips = el.querySelector<HTMLElement>(".pips")!;
  const dots = el.querySelector<HTMLElement>(".dots")!;
  scoreB.textContent = prevTotal.toLocaleString();
  for (let i = 0; i < GRID_MAX_MISSES; i++) pips.append(document.createElement("i"));
  for (let i = 0; i < match.rounds.length; i++) {
    const d = document.createElement("i");
    d.className = i < results.length ? (results[i].found ? "won" : "lost") : i === index ? "now" : "";
    dots.append(d);
  }
  let started = false;
  let ended = false;
  let startAt = 0;
  let misses = 0;
  let hinted = false;
  const elapsed = () => (started ? performance.now() - startAt : 0);
  /** What a right answer is worth at this moment: it falls with the clock and with every miss. */
  const worthNow = () => scoreForGrid(misses, hinted, elapsed());
  const showWorth = () => {
    const w = worthNow();
    worthB.textContent = w.toLocaleString();
    el.querySelector(".worth")!.classList.toggle("low", w < MAX_POINTS / 2);
  };
  showWorth();
  const timeBar = el.querySelector<HTMLElement>(".timebar-top div")!;

  const feed = el.querySelector<HTMLElement>(".feed")!;
  feed.style.setProperty("--cols", String(cols));
  feed.style.setProperty("--rows", String(rows));
  const timerEl = el.querySelector<HTMLElement>(".timer")!;
  const hintBtn = el.querySelector<HTMLButtonElement>(".hint-btn")!;
  const hintEl = el.querySelector<HTMLElement>(".hint")!;
  if (round.target.description) {
    hintEl.textContent = round.target.description;
    hintBtn.addEventListener("click", () => {
      if (!started || ended) return;
      hintBtn.classList.remove("attn");
      hinted = true; // once revealed, the cost applies even if you hide it again
      hintEl.hidden = !hintEl.hidden;
      hintBtn.classList.add("used");
      showWorth();
    });
  } else hintBtn.hidden = true;

  const tick = () => {
    if (ended || !root.contains(el)) return;
    const e = Math.min(elapsed(), ROUND_LIMIT_MS);
    timerEl.textContent = (e / 1000).toFixed(1);
    paintTimer(timerEl, timeBar, e, ROUND_LIMIT_MS);
    showWorth();
    if (e >= ROUND_LIMIT_MS) return finish(false); // time's up: nothing left to win
    requestAnimationFrame(tick);
  };

  const finish = (found: boolean) => {
    if (ended) return;
    ended = true;
    const timeMs = Math.min(elapsed(), ROUND_LIMIT_MS);
    const points = found ? scoreForGrid(misses, hinted, timeMs) : 0;
    timerEl.textContent = (timeMs / 1000).toFixed(1);
    feed.classList.add("done");
    const result: RoundResult = { title: round.target.title, found, timeMs, wrongTaps: misses, points, hinted };
    countUp((n) => (scoreB.textContent = (prevTotal + n).toLocaleString()), points, 700);
    replay(scoreB.parentElement!, "bump");
    dots.children[index]?.classList.remove("now");
    dots.children[index]?.classList.add(found ? "won" : "lost", "pop");
    showRoundEnd(root, el, match, index, [...results, result], onFinish);
  };

  const tiles: HTMLButtonElement[] = [];
  let settled = 0;
  const begin = () => {
    if (started || !root.contains(el)) return;
    started = true;
    stopMusic();
    feed.querySelector(".grid-loading")?.remove();
    feed.classList.remove("pre");
    feed.classList.add("enter");
    startAt = performance.now();
    requestAnimationFrame(tick);
  };
  const settle = () => {
    if (++settled >= round.options.length) begin();
  };

  round.options.forEach((c, i) => {
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "tile";
    tile.style.setProperty("--i", String(i));
    tile.setAttribute("aria-label", `Photo ${i + 1}`);
    const img = document.createElement("img");
    img.alt = ""; // the picture is the puzzle: no text that gives it away
    img.draggable = false;
    img.addEventListener("load", () => {
      tile.classList.add("loaded");
      settle();
    });
    img.addEventListener("error", () => {
      tile.classList.add("loaded");
      settle();
    });
    img.src = c.thumbUrl;
    tile.append(img);
    tile.addEventListener("click", (ev) => {
      if (!started || ended || tile.disabled) return;
      if (i === round.targetIndex) {
        tile.classList.add("correct");
        correctFeedback();
        const r = tile.getBoundingClientRect();
        floatText(el, `+${scoreForGrid(misses, hinted, elapsed())}`, r.left + r.width / 2, r.top + r.height / 2, "big");
        flash(el, "ok");
        finish(true);
      } else if (!tile.classList.contains("wrong")) {
        tile.classList.add("wrong", "shake");
        tile.disabled = true;
        misses++;
        wrongFeedback();
        floatText(el, "−25%", ev.clientX, ev.clientY, "bad");
        flash(el, "bad");
        pips.children[misses - 1]?.classList.add("gone");
        showWorth();
        replay(el.querySelector(".worth")!, "bump");
        nudgeHint(hintBtn);
        if (misses >= GRID_MAX_MISSES) finish(false); // 100% penalty: out for the round
      }
    });
    tiles.push(tile);
  });
  // A collage: each picture at its own shape, all on one screen.
  feed.classList.add("collage");
  mountCollage(feed, tiles, round.options.map((c) => (c.width > 0 && c.height > 0 ? c.width / c.height : 1)));
  setTimeout(begin, PRELOAD_TIMEOUT_MS);
}

function showRoundEnd(
  root: HTMLElement,
  el: HTMLElement,
  match: GridMatch,
  index: number,
  results: RoundResult[],
  onFinish: Finish,
): void {
  const last = results[results.length - 1];
  const round = match.rounds[index];
  const isLast = index === match.rounds.length - 1;
  el.querySelectorAll(".tile")[round.targetIndex]?.classList.add("correct"); // show the answer even if they were out

  const panel = document.createElement("div");
  panel.className = "overlay end" + (last.found ? " won" : " lost");
  panel.innerHTML = `
    <div class="panel">
      <h2></h2>
      <p class="rating"></p>
      <p class="points"></p>
      <div class="timebar"><div></div></div>
      <p class="note"></p>
      <button class="btn primary reveal-btn" type="button">See the answer</button>
      <button class="btn ghost next-btn" type="button"></button>
    </div>
  `;
  const timedOut = !last.found && last.wrongTaps < GRID_MAX_MISSES;
  panel.querySelector("h2")!.textContent = last.found ? "Found it!" : timedOut ? "Time's up" : "Out for this round";
  panel.querySelector(".rating")!.textContent = last.found ? rating(last.points, true) : timedOut ? "Too slow!" : "Out of guesses";
  panel.querySelector(".points")!.textContent = "+0";
  panel.querySelector<HTMLElement>(".timebar div")!.style.width = `${Math.round((last.points / MAX_POINTS) * 100)}%`;
  const penalty = Math.min(100, Math.round((1 - gridValue(last.wrongTaps)) * 100));
  panel.querySelector(".note")!.textContent =
    `${last.title} · ${(last.timeMs / 1000).toFixed(1)}s` +
    (last.wrongTaps ? ` · ${last.wrongTaps} wrong (−${penalty}%)` : last.found ? " · first try" : "") +
    (last.hinted ? " · hint −25%" : "");
  const goNext = () => (isLast ? onFinish(match, results) : playRound(root, match, index + 1, results, onFinish));
  const nextLabel = isLast ? "See results" : "Next round";
  panel.querySelector(".next-btn")!.textContent = nextLabel;
  panel.querySelector(".next-btn")!.addEventListener("click", goNext);
  panel.querySelector(".reveal-btn")!.addEventListener("click", () =>
    showReveal(el, { target: round.target, feed: round.options, targetIndex: round.targetIndex, done: [] }, nextLabel, goNext),
  );
  setTimeout(
    () => {
      if (!root.contains(el)) return;
      el.append(panel);
      const pts = panel.querySelector<HTMLElement>(".points")!;
      countUp((n) => (pts.textContent = `+${n}`), last.points, 900);
      if (last.found) {
        confetti(panel, last.points >= 750 ? 60 : 30);
        winFeedback();
      }
    },
    last.found ? 450 : 250,
  );
}
