export interface PhotoInfo {
  title: string;
  /** Commons file name without the "File:" prefix. */
  fileName: string;
  thumbUrl?: string;
}

const articleUrl = (title: string) => `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`;
const fileUrl = (fileName: string) =>
  `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(fileName.replace(/ /g, "_"))}`;

function link(href: string, text: string): HTMLAnchorElement {
  const a = document.createElement("a");
  a.href = href;
  a.textContent = text;
  a.target = "_blank";
  a.rel = "noopener";
  return a;
}

/**
 * An expandable list of every photo from a game: the picture itself, a link to the Wikipedia
 * article it belongs to, and a link to the photo's page on Wikimedia Commons (author, licence).
 */
export function photoList(summary: string, photos: readonly PhotoInfo[]): HTMLElement {
  const det = document.createElement("details");
  det.className = "photo-list";
  const sum = document.createElement("summary");
  sum.textContent = summary;
  const ul = document.createElement("ul");
  ul.className = "credits";
  for (const p of photos) {
    const li = document.createElement("li");
    if (p.thumbUrl) {
      const pic = link(fileUrl(p.fileName), "");
      pic.className = "credit-pic";
      pic.setAttribute("aria-label", `Photo of ${p.title} on Wikimedia Commons`);
      const img = document.createElement("img");
      img.src = p.thumbUrl;
      img.alt = "";
      img.loading = "lazy";
      pic.append(img);
      li.append(pic);
    }
    const text = document.createElement("div");
    text.className = "credit-text";
    const name = document.createElement("strong");
    name.textContent = p.title;
    const links = document.createElement("div");
    links.className = "credit-links";
    links.append(link(articleUrl(p.title), "Wikipedia article"), " · ", link(fileUrl(p.fileName), "Photo, author and licence"));
    text.append(name, links);
    li.append(text);
    ul.append(li);
  }
  det.append(sum, ul);
  return det;
}
