import type { ApiPage, Candidate } from "./types";

/** File-name patterns that make for unfair or unrecognizable images. */
export const BAD_FILE_PATTERN =
  /\b(map|maps|flag|flags|logo|logos|coat[ _-]?of[ _-]?arms|arms|locator|location|diagram|chart|seal|emblem|signature|icon|symbol|banner|wordmark)\b|\.svg$/i;

/** Normalize a Commons file name ("Foo_bar.jpg") so patterns match word-wise. */
function words(fileName: string): string {
  return fileName.replace(/[_\-.]+/g, " ");
}

export function isBadFileName(fileName: string): boolean {
  // .svg is checked on the raw name; word patterns on the normalized one.
  return /\.svg$/i.test(fileName) || BAD_FILE_PATTERN.test(words(fileName));
}

/**
 * Turn raw API pages into candidates, dropping pages with no image,
 * disambiguation pages, and images whose file names look like maps, flags, etc.
 * `blocklist` holds reported file names (compared case-insensitively).
 */
export function toCandidates(
  pages: ApiPage[],
  blocklist: ReadonlySet<string> = new Set(),
): Candidate[] {
  const blocked = new Set([...blocklist].map((n) => n.toLowerCase()));
  const out: Candidate[] = [];
  for (const p of pages) {
    if (p.missing || !p.thumbnail || !p.pageimage) continue;
    if (p.pageprops && "disambiguation" in p.pageprops) continue;
    if (isBadFileName(p.pageimage)) continue;
    if (blocked.has(p.pageimage.toLowerCase())) continue;
    out.push({
      pageId: p.pageid,
      title: p.title,
      description: p.description ?? "",
      thumbUrl: p.thumbnail.source,
      width: p.thumbnail.width,
      height: p.thumbnail.height,
      fileName: p.pageimage,
    });
  }
  return out;
}
