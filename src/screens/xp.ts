import { MAX_LEVEL, MODES, getMode, isUnlocked, progressFor } from "../game/levels";
import { xpFor, type XpGain } from "../game/progress";
import { themeLabel, type ThemeId } from "../wiki/api";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

/** "Level 3" plus a progress bar toward the next level. */
export function levelBar(theme: string): HTMLElement {
  const p = progressFor(xpFor(theme));
  const box = el("div", "levelbar");
  box.append(el("span", "lv", `Level ${p.level}`));
  const bar = el("div", "bar");
  const fill = el("div", "fill");
  fill.style.width = p.into === null ? "100%" : `${Math.round((p.into / p.span!) * 100)}%`;
  bar.append(fill);
  box.append(bar);
  box.append(
    el("span", "xp", p.into === null ? "Max level" : `${p.into.toLocaleString()} / ${p.span!.toLocaleString()} XP`),
  );
  return box;
}

/** After a match: XP gained, and a level-up message with what it unlocked. */
export function xpGainBox(g: XpGain): HTMLElement {
  const box = el("div", "xpgain");
  const mult = g.mode.xpMultiplier !== 1 ? ` (${g.mode.label} ×${g.mode.xpMultiplier})` : "";
  box.append(el("strong", "", `+${g.gained.toLocaleString()} ${themeLabel(g.theme as ThemeId)} XP${mult}`));
  if (g.levelAfter > g.levelBefore) {
    box.classList.add("levelup");
    box.append(el("div", "", `Level up! ${themeLabel(g.theme as ThemeId)} is now level ${g.levelAfter}.`));
    const unlocked = MODES.filter(
      (m) => isUnlocked(m, g.levelAfter, g.theme) && !isUnlocked(m, g.levelBefore, g.theme),
    );
    if (unlocked.length) box.append(el("div", "", `Unlocked: ${unlocked.map((m) => m.label).join(", ")}`));
  }
  box.append(levelBar(g.theme));
  return box;
}

export { getMode, MAX_LEVEL };
