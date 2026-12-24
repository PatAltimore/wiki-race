import { customId, customName, isCustomTheme } from "../wiki/custom";
import { THEME_IDS, themeLabel, type ThemeId } from "../wiki/api";
import { MODES, isUnlocked, levelFor, type Mode } from "../game/levels";
import { xpFor } from "../game/progress";
import { levelBar } from "./xp";

/** Step 1: choose a theme (with your level). Step 2: choose a difficulty you've unlocked. */
export function pickTheme(
  root: HTMLElement,
  heading: string,
  backHref: string,
  onPick: (theme: ThemeId, mode: Mode) => void,
): void {
  const themes = () => {
    root.innerHTML = `
      <main class="screen">
        <h1></h1>
        <div class="menu themes"></div>
        <form class="custom-cat" autocomplete="off">
          <label for="cat">Or play any Wikipedia category</label>
          <input class="input" id="cat" maxlength="100" placeholder="e.g. Castles in Wales" />
          <button class="btn" type="submit">Use this category</button>
          <p class="note" id="cat-msg" role="alert"></p>
        </form>
        <a class="btn ghost" href="${backHref}">Back</a>
      </main>`;
    root.querySelector("h1")!.textContent = heading;
    const list = root.querySelector(".themes")!;
    for (const id of THEME_IDS) {
      const b = document.createElement("button");
      b.className = "btn theme-btn";
      b.type = "button";
      const name = document.createElement("span");
      name.textContent = themeLabel(id) + (id === "chaos" ? " (unfiltered)" : "");
      b.append(name, levelBar(id));
      b.addEventListener("click", () => modes(id));
      list.append(b);
    }
    root.querySelector<HTMLFormElement>(".custom-cat")!.addEventListener("submit", (e) => {
      e.preventDefault();
      const id = customId(root.querySelector<HTMLInputElement>("#cat")!.value);
      if (!id) {
        root.querySelector("#cat-msg")!.textContent = "Type a Wikipedia category name, like Castles in Wales.";
        return;
      }
      modes(id);
    });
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
    if (isCustomTheme(theme)) {
      const n = document.createElement("p");
      n.className = "note";
      n.textContent = `Category: ${customName(theme)}. Custom categories share one level.`;
      root.querySelector("#lv")!.after(n);
    }
    const list = root.querySelector(".modes")!;
    for (const m of MODES) {
      const open = isUnlocked(m, level, theme);
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn mode-btn" + (open ? "" : " locked");
      b.disabled = !open;
      const top = document.createElement("span");
      top.className = "mode-top";
      top.textContent = m.label;
      const sub = document.createElement("span");
      sub.className = "mode-sub";
      sub.textContent = open
        ? `${m.blurb} · ×${m.xpMultiplier} XP`
        : m.lookalikes && theme === "chaos"
          ? "Not available for Chaos"
          : `🔒 Reach level ${m.minLevel} · ${m.blurb}`;
      b.append(top, sub);
      if (open) b.addEventListener("click", () => onPick(theme, m));
      list.append(b);
    }
    root.querySelector("#back")!.addEventListener("click", themes);
  };

  themes();
}
