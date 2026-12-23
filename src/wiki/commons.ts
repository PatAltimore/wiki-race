export interface Credit {
  author: string;
  license: string;
  licenseUrl: string;
  /** Page for the file on Commons. */
  filePageUrl: string;
}

interface ExtValue {
  value?: string;
}
interface CommonsPage {
  title: string;
  missing?: boolean;
  imageinfo?: {
    descriptionurl?: string;
    extmetadata?: Record<string, ExtValue | undefined>;
  }[];
}
export interface CommonsResponse {
  query?: { pages?: CommonsPage[] };
}

/** Key used to match file names ("Foo_bar.jpg" and "File:Foo bar.jpg" agree). */
export function fileKey(name: string): string {
  return name.replace(/^File:/i, "").replace(/_/g, " ").trim().toLowerCase();
}

export function filePageUrl(fileName: string): string {
  return `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(fileName.replace(/ /g, "_"))}`;
}

/** extmetadata values are HTML; reduce to plain text without executing anything. */
export function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  return (doc.body.textContent ?? "").replace(/\s+/g, " ").trim();
}

export function parseCredits(data: CommonsResponse): Map<string, Credit> {
  const out = new Map<string, Credit>();
  for (const p of data.query?.pages ?? []) {
    const info = p.imageinfo?.[0];
    if (p.missing || !info) continue;
    const meta = info.extmetadata ?? {};
    const author = htmlToText(meta.Artist?.value ?? "") || "Unknown author";
    const license =
      htmlToText(meta.LicenseShortName?.value ?? "") || htmlToText(meta.UsageTerms?.value ?? "");
    const licenseUrl = meta.LicenseUrl?.value ?? "";
    out.set(fileKey(p.title), {
      author,
      license: license || "See file page",
      // Only ever link to http(s).
      licenseUrl: /^https?:\/\//i.test(licenseUrl) ? licenseUrl : "",
      filePageUrl: info.descriptionurl && /^https?:\/\//i.test(info.descriptionurl)
        ? info.descriptionurl
        : filePageUrl(p.title.replace(/^File:/i, "")),
    });
  }
  return out;
}
