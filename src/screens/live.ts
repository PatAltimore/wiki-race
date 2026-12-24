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
import { customId } from "../wiki/custom";
import { MODES, isUnlocked } from "../game/levels";
import { awardXp, levelOf, type XpGain } from "../game/progress";
import { xpGainBox } from "./xp";
import { replay } from "../animate";
import {
  correctFeedback,
  fanfareFeedback,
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
  let gain: XpGain | null = null;
  // The host's picks. The lobby is redrawn whenever a player joins or leaves, so the
  // picks live here rather than in the form, or each join would reset them.
  const pick = { theme: "", cat: "", mode: "normal", typing: false };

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
        gameTheme = m.theme;
        gameMode = m.mode;
        gain = null;
        return showBuilding(m.theme);
      case "prepare":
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
        return;
      }
      case "round_end":
        players = m.players;
        return showRoundEnd(m);
      case "final":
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
      sel.append(new Option("Custom category…", "custom"));
      const catIn = el("input", "input");
      catIn.placeholder = "Wikipedia category, e.g. Castles in Wales";
      catIn.maxLength = 100;
      if (pick.theme && [...sel.options].some((o) => o.value === pick.theme)) sel.value = pick.theme;
      catIn.value = pick.cat;
      catIn.hidden = sel.value !== "custom";
      const themeValue = () => (sel.value === "custom" ? (customId(catIn.value) ?? "") : sel.value);
      const modeSel = el("select", "input");
      // Only difficulties your own level for the chosen theme has unlocked can be picked.
      const fillModes = () => {
        const level = levelOf(sel.value);
        const prev = modeSel.value || modeSel.dataset.want || "normal";
        modeSel.replaceChildren();
        for (const m of MODES) {
          const open = isUnlocked(m, level, sel.value === "custom" ? "cat:x" : sel.value);
          const o = new Option(open ? `${m.label} · ${m.blurb}` : `${m.label} (locked)`, m.id);
          o.disabled = !open;
          modeSel.append(o);
        }
        modeSel.value = [...modeSel.options].some((o) => o.value === prev && !o.disabled) ? prev : "normal";
        pick.mode = modeSel.value;
      };
      sel.addEventListener("change", () => {
        pick.theme = sel.value;
        catIn.hidden = sel.value !== "custom";
        if (sel.value === "custom") catIn.focus();
        fillModes();
      });
      catIn.addEventListener("input", () => {
        pick.cat = catIn.value;
        fillModes();
      });
      catIn.addEventListener("focus", () => (pick.typing = true));
      catIn.addEventListener("blur", () => (pick.typing = false));
      modeSel.addEventListener("change", () => (pick.mode = modeSel.value));
      // Show the saved difficulty again after the lobby is redrawn.
      modeSel.dataset.want = pick.mode;
      fillModes();
      const lv = el("p", "note");
      const showLv = () =>
        (lv.textContent =
          sel.value === "custom"
            ? `Your custom category level: ${levelOf("custom")}`
            : `Your ${themeLabel(sel.value as ThemeId)} level: ${levelOf(sel.value)}`);
      sel.addEventListener("change", showLv);
      showLv();
      const go = el("button", "btn primary", "Start race");
      go.type = "button";
      go.disabled = players.filter((p) => p.connected).length < MIN_PLAYERS;
      go.addEventListener("click", () => {
        const theme = themeValue();
        if (!theme) {
          catIn.focus();
          lv.textContent = "Type a Wikipedia category name first.";
          return;
        }
        client.send({ t: "start", theme, mode: modeSel.value });
      });
      hc.append(sel, catIn, modeSel, lv, go);
      if (pick.typing && !catIn.hidden) {
        catIn.focus(); // keep typing through a join
        catIn.setSelectionRange(catIn.value.length, catIn.value.length);
      }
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
    progress = [];
    root.innerHTML = `
      <div class="round">
        <header class="target-bar">
          <div class="target-main"><span class="round-no"></span><strong class="target-title"></strong></div>
          <div class="target-side"><button class="hint-btn" type="button">Hint (−25%)</button><span class="timer">0.0</span></div>
          <p class="hint"></p>
          <div class="chips"></div>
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
    r.querySelector(".target-title")!.textContent = m.target.title;
    const hintBtn = r.querySelector<HTMLButtonElement>(".hint-btn")!;
    const hintEl = r.querySelector<HTMLElement>(".hint")!;
    hintEl.hidden = true;
    if (!m.target.hasHint) hintBtn.hidden = true;
    // The server only sends the hint when asked, and takes 25% off this round's points.
    hintBtn.addEventListener("click", () => {
      if (round?.startAt == null || round.foundMs != null || hintBtn.classList.contains("used")) return;
      hintBtn.classList.add("used");
      client.send({ t: "hint" });
    });

    const feed = r.querySelector<HTMLElement>(".feed")!;
    feed.classList.add(`cols-${m.columns}`, "pre"); // cards pop in at GO
    const preloadCount = PRELOAD_COUNT * m.columns;
    const st: RoundState = {
      index: m.index,
      total: m.total,
      limitMs: m.limitMs,
      startAt: null,
      penaltyMs: 0,
      foundMs: null,
      out: false,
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
      const card = el("button", "card");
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
      feed.append(card);
    });
    setTimeout(ready, 5000); // don't hold everyone up for one slow image
    updateChips();
  }

  /** Scroll the whole feed past, fast, with the category shown, then return to the top. */
  function preview(st: RoundState, ms: number): void {
    const banner = el("div", "preview-banner");
    banner.append(
      el("span", "", "Category"),
      el("strong", "", themeLabel(gameTheme as ThemeId)),
      el("small", "", `${st.cards.length} images`),
    );
    st.root.append(banner);
    st.overlay.classList.add("peek"); // the countdown screen is hidden while the images go by
    st.feed.classList.remove("pre");
    st.feed.classList.add("previewing");
    const t0 = performance.now();
    const run = Math.max(500, ms - 300);
    const step = (now: number) => {
      if (round !== st || !st.root.isConnected) return;
      const p = Math.min(1, (now - t0) / run);
      const max = document.documentElement.scrollHeight - window.innerHeight;
      window.scrollTo(0, max * p);
      if (p < 1) requestAnimationFrame(step);
      else finish();
    };
    const finish = () => {
      window.scrollTo(0, 0);
      banner.remove();
      st.feed.classList.remove("previewing");
      st.overlay.classList.remove("peek");
    };
    window.setTimeout(() => round === st && st.overlay.classList.contains("peek") && finish(), ms); // backstop
    requestAnimationFrame(step);
  }

  function onGo(startAt: number, limitMs: number, previewMs: number): void {
    const st = round;
    if (!st) return;
    st.startAt = startAt;
    st.limitMs = limitMs;
    // 3, 2, 1, GO! timed against the server's start time, so everyone sees GO together.
    st.overlay.querySelector(".cd-note")?.remove();
    const num = st.overlay.querySelector<HTMLElement>(".cd-num")!;
    num.hidden = false;
    // Round 1: scroll through every image first (category on screen), then the countdown.
    const previewEnd = startAt - 3000;
    const previewed = previewMs > 0 && serverNow() < previewEnd - 500;
    if (previewed) preview(st, previewEnd - serverNow());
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
      const note = el("div", "waiting", "Found it! Waiting for the others…");
      st.root.append(note);
    } else {
      card.classList.add("wrong", "shake");
      wrongFeedback();
      st.timer.classList.add("penalty");
      setTimeout(() => st.timer.classList.remove("penalty"), 400);
    }
  }

  function updateChips(): void {
    const st = round;
    if (!st) return;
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
      st.chips.append(chip);
    }
  }

  function showRoundEnd(m: Extract<Wire, { t: "round_end" }>): void {
    const st = round;
    stopTicker();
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
    const sheet = el("div", "sheet");
    sheet.append(el("h2", "", `Round ${m.index + 1}/${m.total}`));
    const t = el("p", "note");
    t.append("It was ");
    const a = el("a", "", m.target.title);
    a.href = `https://en.wikipedia.org/wiki/${encodeURIComponent(m.target.title.replace(/ /g, "_"))}`;
    a.target = "_blank";
    a.rel = "noopener";
    t.append(a);
    sheet.append(t);

    const table = el("table", "versus");
    table.innerHTML = `<thead><tr><th>Player</th><th>Time</th><th>Round</th><th>Total</th></tr></thead><tbody></tbody>`;
    const ranked = [...m.results].sort((x, y) => y.points - x.points);
    for (const r of ranked) {
      const p = m.players.find((x) => x.id === r.id);
      const tr = el("tr");
      const th = el("th", "", (p?.nickname ?? "?") + (r.id === me ? " (you)" : ""));
      const time = el("td", "", r.found ? `${secs(r.timeMs)}s` : "missed");
      const pts = el("td", r.points ? "win" : "", `+${r.points}${r.hinted ? " (hint)" : ""}`);
      const tot = el("td", "", String(p?.total ?? 0));
      tr.append(th, time, pts, tot);
      table.tBodies[0].append(tr);
    }
    sheet.append(table);
    const next = el("p", "note", m.index + 1 < m.total ? "Next round in…" : "Final results in…");
    sheet.append(next);
    const until = serverNow() + m.nextInMs;
    const count = window.setInterval(() => {
      if (!sheet.isConnected) return clearInterval(count);
      next.textContent = `${m.index + 1 < m.total ? "Next round" : "Final results"} in ${Math.max(0, Math.ceil((until - serverNow()) / 1000))}s`;
    }, 250);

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
      li.textContent = `${["🥇", "🥈", "🥉"][i] ?? `${i + 1}.`} ${p.nickname}${p.id === me ? " (you)" : ""} — ${p.total}`;
      ol.append(li);
    });
    const me_ = players.find((p) => p.id === me);
    fanfareFeedback(!!me_ && sorted[0]?.id === me_.id);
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
