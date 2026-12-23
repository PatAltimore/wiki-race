export type Tab = "inbox" | "friends" | "stats";

/** Tab bar shared by Inbox, Friends and Stats. */
export function tabsHtml(active: Tab): string {
  const t = (id: Tab, label: string) =>
    `<a class="tab${id === active ? " active" : ""}" href="#/${id}"${id === active ? ' aria-current="page"' : ""}>${label}</a>`;
  return `<nav class="tabs">${t("inbox", "Inbox")}${t("friends", "Friends")}${t("stats", "Stats")}</nav>`;
}
