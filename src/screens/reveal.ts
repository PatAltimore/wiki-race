import type { Round } from "../game/match";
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
 * Replace the round's feed with captioned cards: article link, description,
 * and author/license from Commons (filled in when it arrives).
 */
export function showReveal(
  el: HTMLElement,
  round: Round,
  nextLabel: string,
  onNext: () => void,
): void {
  el.querySelector(".overlay")?.remove();
  el.querySelector(".hint")?.setAttribute("hidden", "");
  const feed = el.querySelector<HTMLElement>(".feed")!;
  feed.className = "feed reveal";
  feed.replaceChildren();

  const reported = loadBlocklist();
  const creditLines = new Map<string, HTMLElement>();

  round.feed.forEach((c, i) => {
    const card = document.createElement("figure");
    card.className = "rcard" + (i === round.targetIndex ? " target" : "");

    const img = document.createElement("img");
    img.src = c.thumbUrl;
    img.alt = c.title;
    img.loading = i < 8 ? "eager" : "lazy";

    const cap = document.createElement("figcaption");
    const title = document.createElement("strong");
    title.append(link(articleUrl(c.title), c.title));
    if (i === round.targetIndex) {
      const tag = document.createElement("span");
      tag.className = "tag";
      tag.textContent = "Target";
      title.append(" ", tag);
    }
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
    creditLines.set(fileKey(c.fileName), credit);
    cap.append(credit);

    const report = document.createElement("button");
    report.type = "button";
    report.className = "report";
    const markReported = () => {
      report.textContent = "Reported";
      report.disabled = true;
    };
    if (reported.has(c.fileName)) markReported();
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
  });

  const bar = document.createElement("div");
  bar.className = "next-bar";
  const next = document.createElement("button");
  next.type = "button";
  next.className = "btn primary";
  next.textContent = nextLabel;
  next.addEventListener("click", onNext);
  bar.append(next);
  el.append(bar);

  // Scroll the target into view first.
  feed.children[round.targetIndex]?.scrollIntoView({ block: "center" });

  getClient()
    .fetchCredits(round.feed.map((c) => c.fileName))
    .then((credits) => fillCredits(round, creditLines, credits))
    .catch(() => fillCredits(round, creditLines, new Map()));
}

function fillCredits(
  round: Round,
  lines: Map<string, HTMLElement>,
  credits: Map<string, Credit>,
): void {
  for (const c of round.feed) {
    const line = lines.get(fileKey(c.fileName));
    if (!line) continue;
    line.replaceChildren();
    const cr = credits.get(fileKey(c.fileName));
    if (!cr) {
      line.append("Image: ", link(filePageUrl(c.fileName), "file page on Commons"));
      continue;
    }
    line.append(
      `${cr.author} · `,
      cr.licenseUrl ? link(cr.licenseUrl, cr.license) : cr.license,
      " · ",
      link(cr.filePageUrl, "file page"),
    );
  }
}
