import { escapeHtml } from "../html";
import { getClient, themeLabel, type ThemeId } from "../wiki/api";
import { pickTheme } from "./picker";
import { getMode, type Mode } from "../game/levels";
import { awardXp, type XpGain } from "../game/progress";
import { xpGainBox } from "./xp";
import { showReveal } from "./reveal";
import { correctFeedback, goFeedback, playMusic, stopMusic, tickFeedback, wrongFeedback, winFeedback } from "../feedback";
import { confetti, countUp, flash, floatText, imagePreview, nudgeHint, paintTimer, rating, replay } from "../animate";
import { previewMsFor } from "../game/preview";
import { renderShareButton } from "./share";
import { buildMatch, roundView, type Match, type RoundResult } from "../game/match";
import {
  ROUND_LIMIT_MS,
  WRONG_PENALTY_MS,
  scoreForRound,
} from "../game/scoring";

/** How many images must finish loading before the clock starts. */
const PRELOAD_COUNT = 8;
/** Start the clock anyway after this long, so one slow image cannot stall a round. */
const PRELOAD_TIMEOUT_MS = 6000;

export type FinishFn = (match: Match, results: RoundResult[]) => void;

export { pickTheme };

export function renderPlay(root: HTMLElement): void {
  stopMusic(); // e.g. "Change theme" from the results screen
  pickTheme(root, "Pick a theme", "#/", (theme, mode) => runSolo(root, theme, mode));
}

/** One solo match. "Play again" runs it again with the same theme and difficulty. */
function runSolo(root: HTMLElement, theme: ThemeId, mode: Mode): void {
  void buildAndRun(root, theme, mode, "#/play", (match, results) => {
    const points = results.reduce((s, r) => s + r.points, 0);
    showSummary(root, match, results, awardXp(match.theme, match.mode, points), () => runSolo(root, theme, mode));
  });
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
  playMusic("scroll"); // the scroll music starts while the match is being built
  root.innerHTML = `
    <main class="screen center">
      <h1>Building match…</h1>
      <p class="note">Fetching ${escapeHtml(themeLabel(theme))} images from Wikipedia. This takes a few seconds.</p>
    </main>
  `;
  try {
    const spare = mode.lookalikes ? 0 : 10;
    const pool = await getClient().fetchPool(theme, mode.feedSize + spare, mode.lookalikes);
    if (!root.querySelector(".center")) return; // user navigated away
    const match = buildMatch(theme, pool, Math.random, mode.id);
    playRound(root, match, 0, [], onFinish);
  } catch (err) {
    if (!root.querySelector(".center")) return;
    stopMusic();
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
          <button class="hint-btn" type="button">Hint (−25%)</button>
          <span class="timer">0.0</span>
        </div>
        <p class="hint" hidden></p>
        <div class="hud">
          <span class="chip score">Score <b>0</b></span>
          <span class="chip streak" hidden>🔥 <b></b></span>
          <span class="dots"></span>
        </div>
        <div class="timebar-top"><div></div></div>
      </header>
      <div class="feed"></div>
      <div class="overlay countdown">
        <div class="cd-card">
          <p class="cd-round"></p>
          <strong class="cd-title"></strong>
          <div class="cd-num loading">Loading images…</div>
        </div>
      </div>
    </div>
  `;
  const el = root.querySelector<HTMLElement>(".round")!;
  el.querySelector(".round-no")!.textContent = `Round ${index + 1}/${match.rounds.length} · Find:`;
  el.querySelector(".target-title")!.textContent = round.target.title;
  el.querySelector(".cd-round")!.textContent = `Round ${index + 1} of ${match.rounds.length}`;
  el.querySelector(".cd-title")!.textContent = round.target.title;
  if (index === 0) playMusic("scroll"); // starts while the images load, before the scroll
  if (index === 0) el.querySelector(".countdown")!.classList.add("first"); // round 1: title stays hidden until the preview is over

  // Score, streak and round dots: always visible, so the match feels like it's going somewhere.
  const prevTotal = results.reduce((s, r) => s + r.points, 0);
  let streak = 0;
  for (let i = results.length - 1; i >= 0 && results[i].found; i--) streak++;
  const scoreB = el.querySelector<HTMLElement>(".score b")!;
  const streakChip = el.querySelector<HTMLElement>(".streak")!;
  scoreB.textContent = prevTotal.toLocaleString();
  const showStreak = (n: number) => {
    streakChip.hidden = n < 2;
    streakChip.querySelector("b")!.textContent = `×${n}`;
  };
  showStreak(streak);
  const dots = el.querySelector<HTMLElement>(".dots")!;
  for (let i = 0; i < match.rounds.length; i++) {
    const d = document.createElement("i");
    d.className = i < results.length ? (results[i].found ? "won" : "lost") : i === index ? "now" : "";
    dots.append(d);
  }

  const hintBtn = el.querySelector<HTMLButtonElement>(".hint-btn")!;
  const hintEl = el.querySelector<HTMLElement>(".hint")!;
  if (round.target.description) {
    hintEl.textContent = round.target.description;
    hintBtn.addEventListener("click", () => {
      if (!started || ended) return;
      hintBtn.classList.remove("attn");
      hinted = true; // once revealed, the cost applies even if you hide it again
      hintEl.hidden = !hintEl.hidden;
      hintBtn.textContent = "Hint (−25%)";
      hintBtn.classList.add("used");
    });
  } else {
    hintBtn.hidden = true;
  }

  const timerEl = el.querySelector<HTMLElement>(".timer")!;
  const timeBar = el.querySelector<HTMLElement>(".timebar-top div")!;
  const mode = getMode(match.mode);
  const preloadCount = PRELOAD_COUNT * mode.columns;
  const feed = el.querySelector<HTMLElement>(".feed")!;
  feed.classList.add(`cols-${mode.columns}`);
  feed.classList.add("pre"); // cards stay hidden until the countdown ends
  const countdown = el.querySelector<HTMLElement>(".countdown")!;
  const cdNum = el.querySelector<HTMLElement>(".cd-num")!;

  let started = false;
  let ended = false;
  let startAt = 0;
  let penaltyMs = 0;
  let wrongTaps = 0;
  let hinted = false;
  const elapsed = () => performance.now() - startAt + penaltyMs;

  const finish = (found: boolean) => {
    if (ended) return;
    ended = true;
    const timeMs = Math.min(elapsed(), ROUND_LIMIT_MS);
    const points = found ? scoreForRound(timeMs, hinted) : 0;
    timerEl.textContent = (timeMs / 1000).toFixed(1);
    feed.classList.add("done");
    el.classList.remove("urgent");
    const result: RoundResult = { title: round.target.title, found, timeMs, wrongTaps, points, hinted };
    // Score counts up in the header, the streak and dot react.
    const scoreChip = scoreB.parentElement!;
    countUp((n) => (scoreB.textContent = (prevTotal + n).toLocaleString()), points, 700);
    replay(scoreChip, "bump");
    dots.children[index]?.classList.remove("now");
    dots.children[index]?.classList.add(found ? "won" : "lost", "pop");
    if (found) {
      showStreak(streak + 1);
      if (streak + 1 >= 2) replay(streakChip, "bump");
    } else showStreak(0);
    showRoundEnd(root, el, match, index, [...results, result], onFinish);
  };

  const tick = () => {
    if (ended || !root.contains(el)) return; // finished, or user left the screen
    const e = elapsed();
    timerEl.textContent = (Math.min(e, ROUND_LIMIT_MS) / 1000).toFixed(1);
    paintTimer(timerEl, timeBar, Math.min(e, ROUND_LIMIT_MS), ROUND_LIMIT_MS);
    if (e >= ROUND_LIMIT_MS - 5000) el.classList.add("urgent"); // red pulsing edges
    if (e >= ROUND_LIMIT_MS) return finish(false);
    requestAnimationFrame(tick);
  };

  const startClock = () => {
    if (started || !root.contains(el)) return;
    started = true;
    startAt = performance.now();
    feed.classList.remove("pre");
    if (!previewed) feed.classList.add("enter"); // already on screen after the preview
    requestAnimationFrame(tick);
  };

  // 3, 2, 1, GO over the target, then the clock starts as the feed pops in.
  let counting = false;
  let previewed = false;
  const runCountdown = () => {
    if (counting || !root.contains(el)) return;
    counting = true;
    cdNum.classList.remove("loading");
    // Round 1: scroll through every image first, then the countdown.
    if (index === 0 && !previewed) {
      previewed = true;
      playMusic("scroll");
      imagePreview({
        host: el,
        feed,
        overlay: countdown,
        category: themeLabel(match.theme),
        count: match.feed.length,
        ms: previewMsFor(match.feed.length),
        alive: () => root.contains(el),
        onDone: () => {
          stopMusic();
          counting = false; // let the countdown itself run now
          runCountdown();
        },
      });
      return;
    }
    const steps = ["3", "2", "1", "GO!"];
    let i = 0;
    const step = () => {
      if (!root.contains(el)) return;
      cdNum.textContent = steps[i];
      cdNum.classList.toggle("go", i === 3);
      replay(cdNum, "pop");
      if (i === 3) {
        goFeedback();
        countdown.classList.add("leaving");
        startClock();
        setTimeout(() => countdown.remove(), 350);
        return;
      }
      tickFeedback();
      i++;
      setTimeout(step, 700);
    };
    step();
  };

  // Build the feed. The first PRELOAD_COUNT images load eagerly and gate the clock.
  let settled = 0;
  const onSettled = () => {
    if (++settled >= preloadCount) runCountdown();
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
    card.style.setProperty("--i", String(Math.min(i, 12)));
    // Earlier answers: greyed out and not tappable, so players can rule them out.
    if (round.done.includes(i)) {
      card.classList.add("used");
      card.disabled = true;
      card.setAttribute("aria-label", "Already an answer");
    }
    card.addEventListener("click", (ev) => {
      if (!started || ended || card.disabled) return;
      if (i === round.targetIndex) {
        card.classList.add("correct");
        correctFeedback();
        const r = card.getBoundingClientRect();
        const pts = scoreForRound(Math.min(elapsed(), ROUND_LIMIT_MS), hinted);
        floatText(el, `+${pts}`, r.left + r.width / 2, r.top + r.height / 2, "big");
        flash(el, "ok");
        finish(true);
      } else if (!card.classList.contains("wrong")) {
        card.classList.add("wrong", "shake");
        wrongTaps++;
        penaltyMs += WRONG_PENALTY_MS;
        wrongFeedback();
        floatText(el, `+${WRONG_PENALTY_MS / 1000}s`, ev.clientX, ev.clientY, "bad");
        flash(el, "bad");
        replay(feed, "hit");
        nudgeHint(hintBtn);
        timerEl.classList.add("penalty");
        setTimeout(() => timerEl.classList.remove("penalty"), 400);
      }
    });
    feed.append(card);
  });
  setTimeout(runCountdown, PRELOAD_TIMEOUT_MS);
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
  panel.querySelector("h2")!.textContent = last.found ? "Found it!" : "Time's up";
  panel.querySelector(".rating")!.textContent = rating(last.points, last.found);
  panel.querySelector(".points")!.textContent = "+0";
  const bar = panel.querySelector<HTMLElement>(".timebar div")!;
  bar.style.width = `${Math.round(Math.max(0, 1 - last.timeMs / ROUND_LIMIT_MS) * 100)}%`;
  panel.querySelector(".note")!.textContent =
    `${last.title} · ${(last.timeMs / 1000).toFixed(1)}s` +
    (last.hinted ? " · hint −25%" : "") +
    (last.wrongTaps ? ` · ${last.wrongTaps} wrong (+${(last.wrongTaps * WRONG_PENALTY_MS) / 1000}s)` : "");
  const goNext = () =>
    isLast ? onFinish(match, results) : playRound(root, match, index + 1, results, onFinish);
  const nextLabel = isLast ? "See results" : "Next round";
  panel.querySelector(".next-btn")!.textContent = nextLabel;
  panel.querySelector(".next-btn")!.addEventListener("click", goNext);
  panel.querySelector(".reveal-btn")!.addEventListener("click", () =>
    showReveal(el, roundView(match, index), nextLabel, goNext),
  );
  // Let the correct card pop for a beat, then bring in the score.
  setTimeout(
    () => {
      if (!root.contains(el)) return;
      el.append(panel);
      const pts = panel.querySelector<HTMLElement>(".points")!;
      countUp((n) => (pts.textContent = `+${n}`), last.points, 900);
      if (last.found) {
        confetti(panel, last.points >= 650 ? 60 : 30);
        winFeedback();
      }
    },
    last.found ? 450 : 250,
  );
}

export type SummaryMatch = Pick<Match, "theme" | "mode" | "feed">;
export interface SummaryOptions {
  /** Where "Change theme" goes (default: the Scroll style picker). */
  change?: () => void;
  /** Text of each round's line (default: time or "missed"). */
  line?: (r: RoundResult) => string;
  /** Added to the share subtitle, e.g. "Grid style". */
  styleLabel?: string;
}

export function showSummary(
  root: HTMLElement,
  match: SummaryMatch,
  results: RoundResult[],
  gain: XpGain | undefined,
  playAgain: () => void,
  opts: SummaryOptions = {},
): void {
  const total = results.reduce((s, r) => s + r.points, 0);
  playMusic("final", 400);
  root.innerHTML = `
    <main class="screen">
      <h1>Match over</h1>
      <p class="points big"></p>
      <ol class="results"></ol>
      <div id="share-slot"></div>
      <button class="btn primary" id="again" type="button">Play again</button>
      <button class="btn ghost" id="change" type="button">Change theme</button>
      <a class="btn ghost" href="#/">Home</a>
    </main>
  `;
  root.querySelector("#again")!.addEventListener("click", playAgain);
  root.querySelector("#change")!.addEventListener("click", () => (opts.change ?? (() => renderPlay(root)))()); // same route, so a link would do nothing
  const totalEl = root.querySelector<HTMLElement>(".points")!;
  countUp((n) => (totalEl.textContent = `${n} points · ${themeLabel(match.theme)}`), total, 1200);
  renderShareButton(root.querySelector("#share-slot")!, {
    heading: "Wiki Race",
    subtitle: `${themeLabel(match.theme)} · ${getMode(match.mode).label}${opts.styleLabel ? ` · ${opts.styleLabel}` : ""}`,
    lines: [{ name: "You", total, results }],
  });
  root.querySelector("#share-slot")!.after(creditsList(match));
  if (gain) root.querySelector(".points")!.after(xpGainBox(gain));
  const ol = root.querySelector(".results")!;
  results.forEach((r, i) => {
    const li = document.createElement("li");
    li.style.setProperty("--i", String(i));
    li.textContent = opts.line
      ? opts.line(r)
      : `${r.title}: ${r.found ? `${(r.timeMs / 1000).toFixed(1)}s` : "missed"} — ${r.points}`;
    ol.append(li);
  });
  if (total >= 2000) {
    (root.firstElementChild as HTMLElement).style.position = "relative";
    confetti(root.firstElementChild as HTMLElement, 50);
  }
}

/** Every image in the match with links to its article and Commons file page. */
function creditsList(match: SummaryMatch): HTMLElement {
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
