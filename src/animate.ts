/** Small DOM animation helpers for the game feel. All are no-ops for reduced motion. */

export function reducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Count a number up from 0, easing out; calls render(n) each frame and with the final value. */
export function countUp(render: (n: number) => void, to: number, ms = 800): void {
  if (reducedMotion() || to <= 0) return render(to);
  const t0 = performance.now();
  const step = (now: number) => {
    const p = Math.min(1, (now - t0) / ms);
    render(Math.round(to * (1 - (1 - p) ** 3)));
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

const COLORS = ["#3366cc", "#14866d", "#fc3", "#dd3333", "#a55858", "#36c"];

/** A burst of confetti pieces falling inside `host` (which must be positioned). */
export function confetti(host: HTMLElement, count = 36): void {
  if (reducedMotion()) return;
  const box = document.createElement("div");
  box.className = "confetti";
  for (let i = 0; i < count; i++) {
    const p = document.createElement("i");
    p.style.left = `${Math.random() * 100}%`;
    p.style.background = COLORS[i % COLORS.length];
    p.style.setProperty("--dx", `${(Math.random() - 0.5) * 160}px`);
    p.style.setProperty("--rot", `${Math.round(Math.random() * 720 - 360)}deg`);
    p.style.animationDelay = `${Math.random() * 0.25}s`;
    p.style.animationDuration = `${1.3 + Math.random() * 0.9}s`;
    box.append(p);
  }
  host.append(box);
  setTimeout(() => box.remove(), 2800);
}

/** Text that floats up from a point and fades, e.g. "+2s" after a wrong tap. */
export function floatText(host: HTMLElement, text: string, clientX: number, clientY: number, cls = ""): void {
  const r = host.getBoundingClientRect();
  const t = document.createElement("span");
  t.className = `floaty ${cls}`.trim();
  t.textContent = text;
  t.style.left = `${clientX - r.left}px`;
  t.style.top = `${clientY - r.top}px`;
  host.append(t);
  setTimeout(() => t.remove(), 900);
}

/** Restart a CSS animation class on an element. */
export function replay(el: HTMLElement, cls: string): void {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

/** A short label for how fast the answer was. */
export function rating(points: number, found: boolean): string {
  if (!found) return "Too slow!";
  if (points >= 850) return "Lightning! ⚡";
  if (points >= 650) return "Great!";
  if (points >= 400) return "Nice!";
  return "Phew!";
}

export interface ImagePreview {
  /** Positioned container for the banner (the round element). */
  host: HTMLElement;
  feed: HTMLElement;
  /** The countdown screen, hidden while the images go past. */
  overlay: HTMLElement;
  category: string;
  count: number;
  ms: number;
  /** False once the player has left the screen: stop quietly. */
  alive: () => boolean;
  onDone?: () => void;
}

/** Scroll the whole feed past, fast, with the category on a banner, then return to the top. */
export function imagePreview(o: ImagePreview): void {
  const mk = (cls: string, text: string, tag: "span" | "strong" | "small" = "span") => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    e.textContent = text;
    return e;
  };
  const banner = document.createElement("div");
  banner.className = "preview-banner";
  const plate = document.createElement("div");
  plate.className = "plate";
  plate.append(mk("", "Category"), mk("", o.category, "strong"), mk("", `${o.count} images`, "small"));
  banner.append(plate);
  o.host.append(banner);
  o.overlay.classList.add("peek");
  o.feed.classList.remove("pre");
  o.feed.classList.add("previewing");
  o.host.classList.add("previewing-round"); // hides the target title: it would give round 1 away
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    window.scrollTo(0, 0);
    banner.remove();
    o.feed.classList.remove("previewing");
    o.host.classList.remove("previewing-round");
    o.overlay.classList.remove("peek");
    o.onDone?.();
  };
  const t0 = performance.now();
  const run = Math.max(500, o.ms - 300);
  const step = (now: number) => {
    if (done) return;
    if (!o.alive()) return void banner.remove();
    const p = Math.min(1, (now - t0) / run);
    window.scrollTo(0, (document.documentElement.scrollHeight - window.innerHeight) * p);
    if (p < 1) requestAnimationFrame(step);
    else finish();
  };
  // Backstop in case animation frames are throttled (a hidden tab).
  window.setTimeout(() => o.alive() && finish(), o.ms);
  requestAnimationFrame(step);
}

/** A quick coloured flash over the screen: green for a find, red for a miss. */
export function flash(host: HTMLElement, kind: "ok" | "bad"): void {
  if (reducedMotion()) return;
  const f = document.createElement("div");
  f.className = `flash-${kind}`;
  host.append(f);
  setTimeout(() => f.remove(), 450);
}

/**
 * Colour and pulse for the round timer as time runs out: green drifts to red, a slow pulse
 * in the last 10 s, a faster one in the last 5, a frantic one in the last 3. A thin bar
 * under the header empties alongside it.
 */
export function paintTimer(timer: HTMLElement, bar: HTMLElement | null, shownMs: number, limitMs: number): void {
  const frac = Math.min(1, Math.max(0, shownMs / limitMs));
  const left = Math.max(0, limitMs - shownMs);
  const hue = String(Math.round(140 * (1 - frac))); // 140 = green, 0 = red
  timer.style.setProperty("--hue", hue);
  timer.classList.toggle("warn", left <= 10_000 && left > 5000);
  timer.classList.toggle("low", left <= 5000 && left > 3000);
  timer.classList.toggle("crit", left <= 3000);
  if (bar) {
    bar.style.setProperty("--hue", hue);
    bar.style.transform = `scaleX(${1 - frac})`;
  }
}

/** After a wrong guess, draw attention to the hint button (if it is still unused). */
export function nudgeHint(btn: HTMLElement | null): void {
  if (!btn || btn.hidden || btn.classList.contains("used")) return;
  btn.classList.add("attn");
  replay(btn, "wiggle");
}
