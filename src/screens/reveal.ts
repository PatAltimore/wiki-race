import type { RoundView } from "../game/match";
import { fileKey, getClient, resetClient } from "../wiki/api";
import { addToBlocklist, loadBlocklist } from "../wiki/blocklist";
import { filePageUrl, type Credit } from "../wiki/commons";

const articleUrl = (title: string) =>
  `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`;

function link(href: string, text: string): HTMLAnchorElement {
  const a = document.createElement("a");
  a.href = href;
  a.textContent = text;
  a.target = "_blank";
  a.rel = "noopener";
  return a;
}

/**
 * Show the answer for this round only: the target's image with its article link,
 * description and Commons credit. The other images stay unrevealed.
 */
export function showReveal(
  el: HTMLElement,
  round: RoundView,
  nextLabel: string,
  onNext: () => void,
): void {
  el.querySelector(".overlay")?.remove();
  el.querySelector(".hint")?.setAttribute("hidden", "");
  const feed = el.querySelector<HTMLElement>(".feed")!;
  feed.className = "feed reveal";
  feed.replaceChildren();

  const c = round.target;
  const card = document.createElement("figure");
  card.className = "rcard target";

  const img = document.createElement("img");
  img.src = c.thumbUrl;
  img.alt = c.title;

  const cap = document.createElement("figcaption");
  const title = document.createElement("strong");
  title.append(link(articleUrl(c.title), c.title));
  cap.append(title);
  if (c.description) {
    const d = document.createElement("div");
    d.className = "desc";
    d.textContent = c.description;
    cap.append(d);
  }
  const credit = document.createElement("div");
  credit.className = "credit";
  credit.textContent = "Loading credit…";
  cap.append(credit);

  const report = document.createElement("button");
  report.type = "button";
  report.className = "report";
  const markReported = () => {
    report.textContent = "Reported";
    report.disabled = true;
  };
  if (loadBlocklist().has(c.fileName)) markReported();
  else {
    report.textContent = "Report image";
    report.addEventListener("click", () => {
      addToBlocklist(c.fileName);
      resetClient(); // later matches skip this file
      markReported();
    });
  }
  cap.append(report);
  card.append(img, cap);
  feed.append(card);

  const bar = document.createElement("div");
  bar.className = "next-bar";
  const next = document.createElement("button");
  next.type = "button";
  next.className = "btn primary";
  next.textContent = nextLabel;
  next.addEventListener("click", onNext);
  bar.append(next);
  el.append(bar);
  window.scrollTo({ top: 0 });

  getClient()
    .fetchCredits([c.fileName])
    .then((credits) => fillCredit(credit, c.fileName, credits))
    .catch(() => fillCredit(credit, c.fileName, new Map()));
}

function fillCredit(line: HTMLElement, fileName: string, credits: Map<string, Credit>): void {
  line.replaceChildren();
  const cr = credits.get(fileKey(fileName));
  if (!cr) {
    line.append("Image: ", link(filePageUrl(fileName), "file page on Commons"));
    return;
  }
  line.append(
    `${cr.author} · `,
    cr.licenseUrl ? link(cr.licenseUrl, cr.license) : cr.license,
    " · ",
    link(cr.filePageUrl, "file page"),
  );
}
