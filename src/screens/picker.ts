import { THEME_IDS, themeLabel, type ThemeId } from "../wiki/api";
import { MODES, isUnlocked, levelFor, type Mode } from "../game/levels";
import { xpFor } from "../game/progress";
import { levelBar } from "./xp";

/** Step 1: choose a theme (with your level). Step 2: choose a difficulty you've unlocked. */
const THEME_ICON: Record<string, string> = {
  animals: "🐾", landmarks: "🏛️", food: "🍕", space: "🚀", art: "🎨", gaming: "🎮", dogs: "🐶", cars: "🏎️", instruments: "🎸", mountains: "🏔️", cats: "🐱", chaos: "🎲",
};
const MODE_ICON: Record<string, string> = {
  easy: "🌱", normal: "🙂", hard: "🔥", expert: "⚡", master: "👑", lookalikes: "🎭",
};

export function pickTheme(
  root: HTMLElement,
  heading: string,
  backHref: string,
  onPick: (theme: ThemeId, mode: Mode) => void,
  style: "scroll" | "grid" = "scroll",
): void {
  const blurb = (m: Mode) =>
    style === "grid" ? `${m.gridSize} photos${m.lookalikes ? " from closely related articles" : ""}` : m.blurb;
  const themes = () => {
    root.innerHTML = `
      <main class="screen">
        <h1></h1>
        <div class="menu themes"></div>
        <a class="btn ghost" href="${backHref}">Back</a>
      </main>`;
    root.querySelector("h1")!.textContent = heading;
    const list = root.querySelector(".themes")!;
    for (const id of THEME_IDS) {
      const b = document.createElement("button");
      b.className = "btn theme-btn";
      b.type = "button";
      const name = document.createElement("span");
      const icon = document.createElement("span");
      icon.className = "icon";
      icon.textContent = THEME_ICON[id] ?? "⭐";
      name.append(icon, themeLabel(id) + (id === "chaos" ? " (unfiltered)" : ""));
      b.append(name, levelBar(id));
      b.addEventListener("click", () => modes(id));
      list.append(b);
    }
  };

  const modes = (theme: ThemeId) => {
    const level = levelFor(xpFor(theme));
    root.innerHTML = `
      <main class="screen">
        <h1></h1>
        <div id="lv"></div>
        <h2>Difficulty</h2>
        <div class="menu modes"></div>
        <button class="btn ghost" id="back" type="button">Choose another theme</button>
      </main>`;
    root.querySelector("h1")!.textContent = themeLabel(theme);
    root.querySelector("#lv")!.append(levelBar(theme));
    const list = root.querySelector(".modes")!;
    for (const m of MODES) {
      const open = isUnlocked(m, level, theme);
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn mode-btn" + (open ? "" : " locked");
      b.disabled = !open;
      const top = document.createElement("span");
      top.className = "mode-top";
      const mi = document.createElement("span");
      mi.className = "icon";
      mi.textContent = open ? (MODE_ICON[m.id] ?? "") : "🔒";
      top.append(mi, m.label);
      const sub = document.createElement("span");
      sub.className = "mode-sub";
      sub.textContent = open
        ? `${blurb(m)} · ×${m.xpMultiplier} XP`
        : m.lookalikes && theme === "chaos"
          ? "Not available for Chaos"
          : `🔒 Reach level ${m.minLevel} · ${blurb(m)}`;
      b.append(top, sub);
      if (open) b.addEventListener("click", () => onPick(theme, m));
      list.append(b);
    }
    root.querySelector("#back")!.addEventListener("click", themes);
  };

  themes();
}
