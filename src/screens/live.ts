import { message, withNickname } from "./challenge";
import { LiveClient } from "../live/client";
import { isLiveConfigured, playerId } from "../live/config";
import {
  MIN_PLAYERS,
  generateRoomCode,
  normalizeRoomCode,
  type PlayerInfo,
  type ProgressEntry,
  type Wire,
} from "../live/protocol";
import { THEME_IDS, themeLabel, type ThemeId } from "../wiki/api";
import { MODES, gridLayout, isUnlocked } from "../game/levels";
import { scoreForGrid, GRID_MAX_MISSES } from "../game/scoring";
import { awardXp, levelOf, type XpGain } from "../game/progress";
import { xpGainBox } from "./xp";
import { mountCollage } from "./collage";
import { countUp, imagePreview, nudgeHint, paintTimer, replay } from "../animate";
import {
  correctFeedback,
  fanfareFeedback,
  playMusic,
  stopMusic,
  goFeedback,
  joinFeedback,
  lowTimeFeedback,
  missFeedback,
  rivalFeedback,
  tickFeedback,
  winFeedback,
  wrongFeedback,
} from "../feedback";

const PRELOAD_COUNT = 8;
let current: LiveClient | null = null;

/** Called by the router on every navigation so a socket never outlives its screen. */
export function leaveLive(): void {
  stopMusic();
  current?.close();
  current = null;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};
const secs = (ms: number) => (ms / 1000).toFixed(1);
const roomLink = (code: string) => `${location.origin}${location.pathname}#/live/${code}`;

// ---- entry: #/live ----

export function renderLiveHome(root: HTMLElement): void {
  if (!isLiveConfigured()) {
    return message(
      root,
      "Live races aren't set up yet",
      "The live server isn't configured. Deploy the worker and set VITE_LIVE_URL (see README).",
    );
  }
  withNickname(root, (nick) => {
    root.innerHTML = `
      <main class="screen">
        <h1>Live race</h1>
        <p class="note">2–6 players race the same images at the same time.</p>
        <button class="btn primary" id="create" type="button">Create a room</button>
        <form class="menu" id="join">
          <input class="input" name="code" maxlength="6" placeholder="Room code" autocapitalize="characters" autocomplete="off" />
          <button class="btn" type="submit">Join</button>
        </form>
        <p class="note" id="err"></p>
        <a class="btn ghost" href="#/">Back</a>
      </main>`;
    root.querySelector("#create")!.addEventListener("click", () => {
      location.hash = `#/live/${generateRoomCode()}?create=1`;
    });
    const form = root.querySelector<HTMLFormElement>("#join")!;
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const code = normalizeRoomCode(String(new FormData(form).get("code") ?? ""));
      if (!code) root.querySelector("#err")!.textContent = "That code doesn't look right.";
      else location.hash = `#/live/${code}`;
    });
    void nick;
  });
}

// ---- room: #/live/CODE[?create=1] ----

export function renderLiveRoom(root: HTMLElement, rawCode: string, create: boolean): void {
  if (!isLiveConfigured()) return renderLiveHome(root);
  const code = normalizeRoomCode(rawCode);
  if (!code) return message(root, "Invalid room code", "That code doesn't look right.", "#/live");
  withNickname(root, (nick) => enterRoom(root, code, nick, create));
}

interface RoundState {
  index: number;
  total: number;
  limitMs: number;
  startAt: number | null;
  penaltyMs: number;
  foundMs: number | null;
  out: boolean;
  /** Grid style: wrong taps so far (each takes 25% off this round's points). */
  misses: number;
  cards: HTMLElement[];
  chips: HTMLElement;
  timer: HTMLElement;
  overlay: HTMLElement;
  feed: HTMLElement;
  root: HTMLElement;
}

function enterRoom(root: HTMLElement, code: string, nickname: string, create: boolean): void {
  leaveLive();
  const me = playerId();
  let offset = 0; // server clock minus local clock
  let players: PlayerInfo[] = [];
  let lobbySeen = false; // so the first lobby message (you arriving) is silent
  let round: RoundState | null = null;
  let progress: ProgressEntry[] = [];
  let ticker = 0;
  let gameTheme = "";
  let gameMode = "normal";
  let gameStyle: "scroll" | "grid" = "scroll";
  let gain: XpGain | null = null;
  // The host's picks. The lobby is redrawn whenever a player joins or leaves, so the
  // picks live here rather than in the form, or each join would reset them.
  const pick = { theme: "", mode: "normal", style: "scroll" as "scroll" | "grid" };

  const serverNow = () => Date.now() + offset;
  const nameOf = (id: string) => players.find((p) => p.id === id)?.nickname ?? "?";
  const alive = () => current === client;

  const client = new LiveClient({
    code,
    playerId: me,
    nickname,
    create,
    onStatus: (s) => {
      if (!alive()) return;
      if (s === "closed" && !root.querySelector(".live-error")) {
        message(root, "Disconnected", "The connection to the room was lost.", "#/live");
      } else if (s === "reconnecting") {
        banner("Reconnecting…");
      } else banner("");
    },
    onMessage: (m) => alive() && onMessage(m),
  });
  current = client;
  root.innerHTML = `<main class="screen center"><h1>Connecting…</h1></main>`;
  client.connect();

  function banner(text: string): void {
    let b = root.querySelector<HTMLElement>(".net-banner");
    if (!text) return b?.remove();
    if (!b) {
      b = el("div", "net-banner");
      document.body.append(b);
      // Removed with the screen: see the cleanup in tick() and leave.
      setTimeout(function watch() {
        if (!root.isConnected || !alive()) b?.remove();
        else setTimeout(watch, 1000);
      }, 1000);
    }
    b.textContent = text;
  }

  function onMessage(m: Wire): void {
    offset = m.now - Date.now();
    switch (m.t) {
      case "welcome":
        return;
      case "lobby":
        if (lobbySeen && m.players.length > players.length) joinFeedback();
        lobbySeen = true;
        players = m.players;
        return showLobby();
      case "building":
        playMusic("scroll"); // the scroll music starts while the race is being built
        gameTheme = m.theme;
        gameMode = m.mode;
        gameStyle = m.style ?? "scroll";
        gain = null;
        return showBuilding(m.theme);
      case "prepare":
        if (m.index === 0) playMusic("scroll"); // keeps playing through the image loading
        else stopMusic();
        return showPrepare(m);
      case "go":
        return onGo(m.startAt, m.limitMs, m.previewMs ?? 0);
      case "progress":
        for (const p of m.players) {
          const was = progress.find((x) => x.id === p.id);
          if (p.id !== me && p.foundMs != null && was?.foundMs == null && round?.foundMs == null) rivalFeedback();
        }
        progress = m.players;
        return updateChips();
      case "tapped":
        return onTapped(m);
      case "hint": {
        if (!round || m.index !== round.index) return;
        const h = round.root.querySelector<HTMLElement>(".hint");
        if (h) {
          h.textContent = m.text;
          h.hidden = false;
        }
        round.root.querySelector(".hint-btn")?.classList.add("used");
        updateWorth(round);
        return;
      }
      case "round_end":
        players = m.players;
        return showRoundEnd(m);
      case "final":
        // "Play again" returns to the lobby with what was just played already selected.
        if (gameTheme) Object.assign(pick, { theme: gameTheme, mode: gameMode, style: gameStyle });
        players = m.players;
        return showFinal(m.feed);
      case "error":
        if (["not_found", "code_taken", "full", "in_progress"].includes(m.code)) {
          message(root, "Can't join that room", m.message, "#/live");
          root.querySelector("main")?.classList.add("live-error");
        } else flash(m.message);
        return;
    }
  }

  function flash(text: string): void {
    const n = root.querySelector(".flash") ?? el("div", "flash");
    n.textContent = text;
    if (!n.isConnected) root.querySelector("main")?.prepend(n);
  }

  // ---- lobby ----

  function showLobby(): void {
    stopTicker();
    playMusic("lobby");
    const host = players.find((p) => p.id === me)?.host ?? false;
    root.innerHTML = `
      <main class="screen">
        <h1>Room <span class="code"></span></h1>
        <p class="note">Share this link so friends can join:</p>
        <input class="input" readonly />
        <button class="btn primary" id="share" type="button">Share invite</button>
        <button class="btn" id="copy" type="button">Copy link</button>
        <h2 class="sub-h">Players (<span id="n"></span>/6)</h2>
        <ul class="players"></ul>
        <div id="host-controls"></div>
        <a class="btn ghost" href="#/">Leave</a>
      </main>`;
    root.querySelector(".code")!.textContent = code;
    const input = root.querySelector<HTMLInputElement>(".input")!;
    input.value = roomLink(code);
    const copy = root.querySelector<HTMLButtonElement>("#copy")!;
    copy.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(input.value);
        copy.textContent = "Copied!";
      } catch {
        input.select();
      }
    });
    const share = root.querySelector<HTMLButtonElement>("#share")!;
    share.addEventListener("click", async () => {
      const data = { title: "Wiki Race", text: `Join my Wiki Race! Room ${code}`, url: input.value };
      if (typeof navigator.share === "function") {
        try {
          await navigator.share(data); // the phone's share sheet: messages, WhatsApp, etc.
        } catch {
          /* cancelled */
        }
        return;
      }
      try {
        await navigator.clipboard.writeText(`${data.text} ${data.url}`);
        share.textContent = "Invite copied!";
      } catch {
        input.select();
      }
    });
    root.querySelector("#n")!.textContent = String(players.length);
    const ul = root.querySelector(".players")!;
    for (const p of players) {
      const li = el("li", p.connected ? "" : "away", p.nickname + (p.id === me ? " (you)" : "") + (p.connected ? "" : " · away"));
      if (p.host) li.append(" ", el("span", "tag", "Host"));
      ul.append(li);
    }
    const hc = root.querySelector("#host-controls")!;
    if (host) {
      const sel = el("select", "input");
      for (const id of THEME_IDS) sel.append(new Option(themeLabel(id) + (id === "chaos" ? " (unfiltered)" : ""), id));
      if (pick.theme && [...sel.options].some((o) => o.value === pick.theme)) sel.value = pick.theme;
      const styleSel = el("select", "input");
      styleSel.append(new Option("Scroll style: scroll a feed, fastest wins", "scroll"), new Option("Grid style: one screen, misses cost 25%", "grid"));
      styleSel.value = pick.style;
      const modeSel = el("select", "input");
      // Only difficulties your own level for the chosen theme has unlocked can be picked.
      const fillModes = () => {
        const level = levelOf(sel.value);
        const prev = modeSel.value || modeSel.dataset.want || "normal";
        modeSel.replaceChildren();
        for (const m of MODES) {
          const open = isUnlocked(m, level, sel.value);
          const blurb = styleSel.value === "grid" ? `${m.gridSize} photos` : m.blurb;
          const o = new Option(open ? `${m.label} · ${blurb}` : `${m.label} (locked)`, m.id);
          o.disabled = !open;
          modeSel.append(o);
        }
        modeSel.value = [...modeSel.options].some((o) => o.value === prev && !o.disabled) ? prev : "normal";
        pick.mode = modeSel.value;
      };
      sel.addEventListener("change", () => {
        pick.theme = sel.value;
        fillModes();
      });
      modeSel.addEventListener("change", () => (pick.mode = modeSel.value));
      styleSel.addEventListener("change", () => {
        pick.style = styleSel.value as "scroll" | "grid";
        fillModes();
      });
      // Show the saved picks again after the lobby is redrawn (it is, whenever someone joins).
      modeSel.dataset.want = pick.mode;
      fillModes();
      const lv = el("p", "note");
      const showLv = () => (lv.textContent = `Your ${themeLabel(sel.value as ThemeId)} level: ${levelOf(sel.value)}`);
      sel.addEventListener("change", showLv);
      showLv();
      const go = el("button", "btn primary", "Start race");
      go.type = "button";
      go.disabled = players.filter((p) => p.connected).length < MIN_PLAYERS;
      go.addEventListener("click", () => client.send({ t: "start", theme: sel.value, mode: modeSel.value, style: styleSel.value as "scroll" | "grid" }));
      hc.append(sel, styleSel, modeSel, lv, go);
      if (players.filter((p) => p.connected).length < MIN_PLAYERS) hc.append(el("p", "note", `Waiting for at least ${MIN_PLAYERS} players…`));
    } else {
      hc.append(el("p", "note", "Waiting for the host to start…"));
    }
  }

  function showBuilding(theme: string): void {
    stopTicker();
    root.innerHTML = `<main class="screen center"><h1>Building the race…</h1><p class="note"></p></main>`;
    root.querySelector(".note")!.textContent = `Fetching ${themeLabel(theme as ThemeId)} images. This takes a few seconds.`;
  }

  // ---- a round ----

  function showPrepare(m: Extract<Wire, { t: "prepare" }>): void {
    stopTicker();
    gameTheme = m.theme; // also set on reconnect, when "building" isn't resent
    gameMode = m.mode;
    gameStyle = m.style ?? "scroll";
    const grid = gameStyle === "grid";
    progress = [];
    root.innerHTML = `
      <div class="round${grid ? " grid-round" : ""}">
        <header class="target-bar">
          <div class="target-main"><span class="round-no"></span><strong class="target-title"></strong></div>
          <div class="target-side"><button class="hint-btn" type="button">Hint (−25%)</button><span class="timer">0.0</span></div>
          <p class="hint"></p>
          ${grid ? `<div class="hud"><span class="chip worth">Worth <b></b></span><span class="pips" title="Misses left before you're out"></span></div>` : ""}
          <div class="chips"></div>
          <div class="timebar-top"><div></div></div>
        </header>
        <div class="feed"></div>
        <div class="overlay countdown loading">
          <div class="cd-card">
            <p class="cd-round"></p>
            <strong class="cd-title"></strong>
            <p class="cd-note">Loading images…</p>
            <div class="cd-num" hidden></div>
          </div>
        </div>
      </div>`;
    const r = root.querySelector<HTMLElement>(".round")!;
    r.querySelector(".round-no")!.textContent = `Round ${m.index + 1}/${m.total} · Find:`;
    r.querySelector(".cd-round")!.textContent = `Round ${m.index + 1} of ${m.total}`;
    r.querySelector(".cd-title")!.textContent = m.target.title;
    if (m.index === 0) r.querySelector(".countdown")!.classList.add("first"); // title waits for the preview to finish
    r.querySelector(".target-title")!.textContent = m.target.title;
    const hintBtn = r.querySelector<HTMLButtonElement>(".hint-btn")!;
    const hintEl = r.querySelector<HTMLElement>(".hint")!;
    hintEl.hidden = true;
    if (!m.target.hasHint) hintBtn.hidden = true;
    // The server only sends the hint when asked, and takes 25% off this round's points.
    hintBtn.addEventListener("click", () => {
      if (round?.startAt == null || round.foundMs != null || hintBtn.classList.contains("used")) return;
      hintBtn.classList.remove("attn");
      hintBtn.classList.add("used");
      client.send({ t: "hint" });
    });

    const feed = r.querySelector<HTMLElement>(".feed")!;
    if (grid) {
      const { cols, rows } = gridLayout(m.feed.length);
      feed.style.setProperty("--cols", String(cols));
      feed.style.setProperty("--rows", String(rows));
      feed.classList.add("grid", "pre");
      const pips = r.querySelector(".pips")!;
      for (let i = 0; i < GRID_MAX_MISSES; i++) pips.append(el("i"));
      // The "waiting for the others" banner takes its space from the start, so showing it later
      // doesn't shrink the board and move the pictures.
      r.append(el("div", "waiting idle", "Found it! Waiting for the others…"));
    } else feed.classList.add(`cols-${m.columns}`, "pre"); // cards pop in at GO
    // Grid style waits for the whole board; scroll style for the first few rows.
    const preloadCount = grid ? m.feed.length : PRELOAD_COUNT * m.columns;
    const st: RoundState = {
      index: m.index,
      total: m.total,
      limitMs: m.limitMs,
      startAt: null,
      penaltyMs: 0,
      foundMs: null,
      out: false,
      misses: 0,
      cards: [],
      chips: r.querySelector<HTMLElement>(".chips")!,
      timer: r.querySelector<HTMLElement>(".timer")!,
      overlay: r.querySelector<HTMLElement>(".loading")!,
      feed,
      root: r,
    };
    round = st;

    let settled = 0;
    let sentReady = false;
    const ready = () => {
      if (sentReady) return;
      sentReady = true;
      st.overlay.querySelector(".cd-note")!.textContent = "Waiting for other players…";
      client.send({ t: "ready" });
    };
    m.feed.forEach((url, i) => {
      const card = el("button", grid ? "card tile" : "card");
      card.style.setProperty("--i", String(Math.min(i, 12)));
      card.type = "button";
      const img = el("img");
      img.alt = "";
      img.draggable = false;
      img.decoding = "async";
      img.addEventListener("load", () => card.classList.add("loaded"), { once: true });
      if (i < preloadCount) {
        const done = () => ++settled >= preloadCount && ready();
        img.addEventListener("load", done, { once: true });
        img.addEventListener("error", done, { once: true });
      } else img.loading = "lazy";
      img.src = url;
      card.append(img);
      if (m.done.includes(i)) {
        card.classList.add("used");
        card.disabled = true;
        card.setAttribute("aria-label", "Already an answer");
      }
      card.addEventListener("click", () => {
        if (card.disabled || !st.startAt || serverNow() < st.startAt || st.foundMs !== null || st.out) return;
        if (card.classList.contains("wrong")) return;
        client.send({ t: "tap", index: i });
      });
      st.cards.push(card);
      if (!grid) feed.append(card); // grid boards are placed by mountCollage
    });
    if (grid) {
      feed.classList.add("collage"); // each picture at its own shape, all on one screen
      mountCollage(feed, st.cards, m.feed.map((_, i) => (m.dims?.[i]?.[0] && m.dims[i][1] ? m.dims[i][0] / m.dims[i][1] : 1)));
    }
    setTimeout(ready, 5000); // don't hold everyone up for one slow image
    updateWorth(st);
    updateChips();
  }

  function onGo(startAt: number, limitMs: number, previewMs: number): void {
    const st = round;
    if (!st) return;
    st.startAt = startAt;
    st.limitMs = limitMs;
    // 3, 2, 1, GO! timed against the server's start time, so everyone sees GO together.
    st.overlay.querySelector(".cd-note")?.remove();
    st.overlay.classList.add("started"); // round 1: the title may show now
    const num = st.overlay.querySelector<HTMLElement>(".cd-num")!;
    num.hidden = false;
    // Round 1: scroll through every image first (category on screen), then the countdown.
    const previewEnd = startAt - 3000;
    const previewed = previewMs > 0 && serverNow() < previewEnd - 500;
    if (!previewed) stopMusic(); // late joiner or no preview: no scroll, no scroll music
    if (previewed) {
      playMusic("scroll");
      imagePreview({
        host: st.root,
        feed: st.feed,
        overlay: st.overlay,
        category: themeLabel(gameTheme as ThemeId),
        count: st.cards.length,
        ms: previewEnd - serverNow(),
        alive: () => round === st && st.root.isConnected,
        onDone: () => stopMusic(),
      });
    }
    const steps: [number, string][] = [[3, "3"], [2, "2"], [1, "1"], [0, "GO!"]];
    for (const [secsLeft, label] of steps) {
      const wait = startAt - secsLeft * 1000 - serverNow();
      if (wait < -400) continue; // joined late: skip steps already gone
      window.setTimeout(() => {
        if (round !== st || !st.root.isConnected) return;
        num.textContent = label;
        num.classList.toggle("go", secsLeft === 0);
        replay(num, "pop");
        if (secsLeft === 0) {
          goFeedback();
          st.overlay.classList.add("leaving");
          st.feed.classList.remove("pre");
          if (!previewed) st.feed.classList.add("enter"); // already on screen after the preview
          window.setTimeout(() => st.overlay.remove(), 350);
        } else tickFeedback();
      }, Math.max(0, wait));
    }
    if (serverNow() > startAt + 400) {
      // Reconnected mid-round: no countdown, straight into the feed.
      st.overlay.remove();
      st.feed.classList.remove("pre");
    }
    stopTicker();
    let lastLow = -1;
    const tick = () => {
      if (round !== st || !st.root.isConnected) return;
      const run = Math.max(0, serverNow() - startAt);
      const shown = st.foundMs ?? Math.min(run + st.penaltyMs, st.limitMs);
      const left = Math.ceil((st.limitMs - shown) / 1000);
      if (st.foundMs == null && run > 0 && left <= 5 && left > 0 && left !== lastLow) {
        lastLow = left;
        lowTimeFeedback();
      }
      st.timer.textContent = secs(shown);
      if (gameStyle === "grid" && st.foundMs == null && !st.out) updateWorth(st);
      paintTimer(st.timer, st.root.querySelector<HTMLElement>(".timebar-top div"), shown, st.limitMs);
      ticker = requestAnimationFrame(tick);
    };
    ticker = requestAnimationFrame(tick);
  }

  function onTapped(m: Extract<Wire, { t: "tapped" }>): void {
    const st = round;
    if (!st || m.index !== st.index) return;
    const card = st.cards[m.card];
    st.penaltyMs = m.penaltyMs;
    if (m.correct) {
      st.foundMs = m.foundMs;
      card.classList.add("correct");
      correctFeedback();
      st.feed.classList.add("done");
      st.timer.textContent = secs(m.foundMs ?? 0);
      st.root.querySelector(".waiting.idle")?.classList.remove("idle");
      if (!st.root.querySelector(".waiting")) st.root.append(el("div", "waiting", "Found it! Waiting for the others…"));
    } else {
      card.classList.add("wrong", "shake");
      (card as HTMLButtonElement).disabled = true;
      wrongFeedback();
      nudgeHint(st.root.querySelector<HTMLElement>(".hint-btn"));
      if (gameStyle === "grid") {
        st.misses++;
        st.root.querySelectorAll(".pips i")[st.misses - 1]?.classList.add("gone");
        updateWorth(st);
        if (m.out) {
          st.out = true;
          st.feed.classList.add("done");
          const w = st.root.querySelector(".waiting");
          if (w) {
            w.textContent = "Out for this round. Waiting for the others…";
            w.classList.remove("idle");
          } else st.root.append(el("div", "waiting", "Out for this round. Waiting for the others…"));
        }
      } else {
        st.timer.classList.add("penalty");
        setTimeout(() => st.timer.classList.remove("penalty"), 400);
      }
    }
  }

  /** Grid style: what a right answer is worth right now. */
  function updateWorth(st: RoundState): void {
    const b = st.root.querySelector<HTMLElement>(".worth b");
    if (!b) return;
    const hinted = !!st.root.querySelector(".hint-btn.used");
    // Falls with the clock (full in the first second, 0 at the limit) and 25% per miss.
    const run = st.foundMs ?? (st.startAt == null ? 0 : Math.max(0, serverNow() - st.startAt));
    const w = scoreForGrid(st.misses, hinted, run);
    b.textContent = w.toLocaleString();
    st.root.querySelector(".worth")!.classList.toggle("low", w < 500);
  }

  function updateChips(): void {
    const st = round;
    if (!st) return;
    const before = new Map([...st.chips.children].map((c) => [(c as HTMLElement).dataset.id, c.textContent]));
    st.chips.replaceChildren();
    const list = players.length ? players : progress.map((p) => ({ id: p.id, nickname: nameOf(p.id) }) as PlayerInfo);
    for (const p of list) {
      const pr = progress.find((x) => x.id === p.id);
      let text = "…";
      let cls = "chip";
      if (pr?.foundMs != null) {
        text = `✓ ${secs(pr.foundMs)}s`;
        cls += " found";
      } else if (pr?.out) text = "out";
      else if (pr && pr.wrong) text = `✗${pr.wrong}`;
      const chip = el("span", cls + (p.id === me ? " me" : ""), `${p.nickname} ${text}`);
      chip.dataset.id = p.id;
      if (before.size && before.get(p.id) !== chip.textContent) chip.classList.add("pop"); // something changed
      st.chips.append(chip);
    }
  }

  function showRoundEnd(m: Extract<Wire, { t: "round_end" }>): void {
    const st = round;
    stopTicker();
    playMusic("board");
    if (st && st.root.isConnected) {
      st.overlay.remove();
      st.cards[m.targetIndex]?.classList.add("correct");
      st.feed.classList.add("done");
      st.root.querySelector(".waiting")?.remove();
      st.cards[m.targetIndex]?.scrollIntoView({ block: "center" });
    }
    const mine = m.results.find((r) => r.id === me);
    if (mine?.found) winFeedback();
    else if (mine) missFeedback();
    // Full-screen leaderboard between rounds: ranked by total, with how far each player moved.
    const sheet = el("div", "sheet");
    sheet.append(el("p", "kicker", `Round ${m.index + 1} of ${m.total}`));
    const t = el("h2", "answer");
    t.append("It was ");
    const a = el("a", "", m.target.title);
    a.href = `https://en.wikipedia.org/wiki/${encodeURIComponent(m.target.title.replace(/ /g, "_"))}`;
    a.target = "_blank";
    a.rel = "noopener";
    t.append(a);
    sheet.append(t);
    // The round's answer: its picture (already loaded in the feed) and description.
    const src = st?.cards[m.targetIndex]?.querySelector("img")?.src;
    if (src || m.target.description) {
      const fig = el("figure", "answer-card");
      if (src) {
        const img = el("img");
        img.src = src;
        img.alt = m.target.title;
        fig.append(img);
      }
      if (m.target.description) fig.append(el("figcaption", "", m.target.description));
      sheet.append(fig);
    }

    const rows = m.players.map((p) => {
      const r = m.results.find((x) => x.id === p.id);
      return { p, r, total: p.total, before: p.total - (r?.points ?? 0) };
    });
    const byTotal = (key: "total" | "before") => [...rows].sort((x, y) => y[key] - x[key]);
    const before = new Map(byTotal("before").map((x, i) => [x.p.id, i]));
    const board = el("ol", "board");
    byTotal("total").forEach((row, rank) => {
      const li = el("li", row.p.id === me ? "me" : "");
      li.style.setProperty("--i", String(rank));
      const moved = (before.get(row.p.id) ?? rank) - rank; // positive: climbed
      const rk = el("span", "rk", ["🥇", "🥈", "🥉"][rank] ?? String(rank + 1));
      const who = el("span", "nm", row.p.nickname + (row.p.id === me ? " (you)" : ""));
      const misses = gameStyle === "grid" && row.r?.wrong ? ` · ${row.r.wrong} miss${row.r.wrong === 1 ? "" : "es"}` : "";
      const sub = el("small", "", row.r?.found ? `${secs(row.r.timeMs)}s${row.r.hinted ? " · hint" : ""}${misses}` : "missed");
      who.append(sub);
      if (moved) who.append(el("span", moved > 0 ? "up" : "down", moved > 0 ? ` ▲${moved}` : ` ▼${-moved}`));
      const pts = el("span", row.r?.points ? "pts win" : "pts", `+${row.r?.points ?? 0}`);
      const tot = el("b", "tot", String(row.before));
      li.append(rk, who, pts, tot);
      board.append(li);
      // Totals roll up from last round's score to the new one once the row has slid in.
      window.setTimeout(() => countUp((n) => (tot.textContent = String(row.before + n)), row.total - row.before, 700), 450 + rank * 120);
    });
    sheet.append(board);
    const next = el("p", "note", "");
    const bar = el("div", "nextbar");
    const fill = el("div");
    fill.style.animationDuration = `${m.nextInMs}ms`;
    bar.append(fill);
    sheet.append(bar, next);
    const until = serverNow() + m.nextInMs;
    const count = window.setInterval(() => {
      if (!sheet.isConnected) return clearInterval(count);
      next.textContent = `${m.index + 1 < m.total ? "Next round" : "Final results"} in ${Math.max(0, Math.ceil((until - serverNow()) / 1000))}s`;
    }, 250);
    next.textContent = `${m.index + 1 < m.total ? "Next round" : "Final results"} in ${Math.ceil(m.nextInMs / 1000)}s`;

    // Attribution for the revealed image.
    const file = el("a", "note", "Image credit and license");
    file.href = `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(m.target.fileName.replace(/ /g, "_"))}`;
    file.target = "_blank";
    file.rel = "noopener";
    sheet.append(file);

    root.querySelector(".sheet")?.remove();
    (st?.root ?? root).append(sheet);
  }

  function showFinal(feedInfo: { title: string; fileName: string }[]): void {
    stopTicker();
    round = null;
    const host = players.find((p) => p.id === me)?.host ?? false;
    root.innerHTML = `<main class="screen"><h1>Final results</h1><ol class="standings"></ol><div id="again"></div><a class="btn ghost" href="#/">Leave</a></main>`;
    const sorted = [...players].sort((a, b) => b.total - a.total);
    const ol = root.querySelector(".standings")!;
    sorted.forEach((p, i) => {
      const li = el("li", p.id === me ? "me" : "");
      li.style.setProperty("--i", String(sorted.length - 1 - i)); // last place first, winner last
      li.textContent = `${["🥇", "🥈", "🥉"][i] ?? `${i + 1}.`} ${p.nickname}${p.id === me ? " (you)" : ""} — ${p.total}`;
      ol.append(li);
    });
    const me_ = players.find((p) => p.id === me);
    fanfareFeedback(!!me_ && sorted[0]?.id === me_.id);
    playMusic("final", 2200); // after the fanfare
    if (me_ && gameTheme && !gain) gain = awardXp(gameTheme, gameMode, me_.total); // once per race
    if (gain) root.querySelector("h1")!.after(xpGainBox(gain));
    const cred = el("details");
    cred.append(el("summary", "", "All images in this race"));
    const ul = el("ul", "credits");
    for (const f of feedInfo) {
      const li = el("li");
      const art = el("a", "", f.title);
      art.href = `https://en.wikipedia.org/wiki/${encodeURIComponent(f.title.replace(/ /g, "_"))}`;
      const img = el("a", "", " (image)");
      img.href = `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(f.fileName.replace(/ /g, "_"))}`;
      for (const x of [art, img]) {
        x.target = "_blank";
        x.rel = "noopener";
      }
      li.append(art, img);
      ul.append(li);
    }
    cred.append(ul);
    root.querySelector("#again")!.before(cred);
    const again = root.querySelector("#again")!;
    if (host) {
      const b = el("button", "btn primary", "Play again");
      b.type = "button";
      b.addEventListener("click", () => client.send({ t: "again" }));
      again.append(b);
    } else again.append(el("p", "note", "Waiting for the host to start another race…"));
  }

  function stopTicker(): void {
    if (ticker) cancelAnimationFrame(ticker);
    ticker = 0;
  }
}
