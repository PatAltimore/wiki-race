/**
 * Custom categories: a player-chosen Wikipedia category used as a theme.
 * The theme id is "cat:" plus the category name without the "Category:" prefix.
 * Pure helpers, shared by the browser and the live-race worker.
 */

export type CustomThemeId = `cat:${string}`;

const PREFIX = "cat:";
export const MAX_CATEGORY_LENGTH = 100;
/** Custom themes share one XP bar, so the picker isn't flooded with entries. */
export const CUSTOM_XP_KEY = "custom";

/** Characters that can't appear in a wiki page title, plus control characters. */
const BAD = /[<>|{}\[\]#\\\u0000-\u001f\u007f]/;

/** Turn what a player typed into a clean category name, or null if it can't be one. */
export function normalizeCategory(input: string): string | null {
  let name = input.trim().replace(/^category\s*:\s*/i, "");
  name = name.replace(/[_\s]+/g, " ").trim();
  if (!name || name.length > MAX_CATEGORY_LENGTH || BAD.test(name)) return null;
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export function customId(input: string): CustomThemeId | null {
  const name = normalizeCategory(input);
  return name ? `${PREFIX}${name}` : null;
}

export function isCustomTheme(id: string): id is CustomThemeId {
  return id.startsWith(PREFIX) && normalizeCategory(id.slice(PREFIX.length)) === id.slice(PREFIX.length);
}

/** The category name, e.g. "Castles in Wales". */
export function customName(id: CustomThemeId): string {
  return id.slice(PREFIX.length);
}

/** The Wikipedia page title to query, e.g. "Category:Castles in Wales". */
export function customCategoryTitle(id: CustomThemeId): string {
  return `Category:${customName(id)}`;
}

/** Key under which a theme's XP is stored. */
export function xpKey(theme: string): string {
  return isCustomTheme(theme) ? CUSTOM_XP_KEY : theme;
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
