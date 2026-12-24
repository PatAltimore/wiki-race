import { toCandidates } from "./filter";
import { loadBlocklist } from "./blocklist";
import { fileKey, parseCredits, type Credit, type CommonsResponse } from "./commons";
import type { ApiResponse, Candidate } from "./types";
import themesJson from "./themes.json";
import { customCategoryTitle, customName, isCustomTheme, type CustomThemeId } from "./custom";

/** Custom categories: how far down, how many subcategories per level, and a cap on API calls. */
const CUSTOM_MAX_DEPTH = 3;
const CUSTOM_PER_LEVEL = 6;
const CUSTOM_REQUEST_BUDGET = 24;
/** Stop searching after this long, so a broad category cannot keep a room waiting. */
const CUSTOM_TIME_LIMIT_MS = 25_000;
/** Maintenance and list categories that hold no useful pictures. */
const SKIP_SUBCATEGORY = /\b(stubs?|templates?|wikipedia|wikiproject|redirects?|navigational|disambiguation|lists?|maintenance)\b/i;

export type BuiltInThemeId = keyof typeof themesJson | "chaos";
export type ThemeId = BuiltInThemeId | CustomThemeId;

/** The fixed themes. Custom categories are typed in by the player. */
export const THEME_IDS: BuiltInThemeId[] = [...(Object.keys(themesJson) as BuiltInThemeId[]), "chaos"];

export function themeLabel(id: ThemeId): string {
  if (isCustomTheme(id)) return customName(id);
  return id === "chaos" ? "Chaos" : themesJson[id as keyof typeof themesJson]?.label ?? String(id);
}

const ENDPOINT = "https://en.wikipedia.org/w/api.php";
const COMMONS_ENDPOINT = "https://commons.wikimedia.org/w/api.php";

const BASE_PARAMS = {
  action: "query",
  format: "json",
  formatversion: "2",
  origin: "*", // anonymous cross-site request
  prop: "pageimages|description|pageprops",
  piprop: "thumbnail|name",
  pithumbsize: "400",
  ppprop: "disambiguation",
  // No pilicense: default returns freely licensed images only.
} as const;

export interface ClientOptions {
  fetchFn?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** Minimum gap between requests. Default 1000 ms. */
  minIntervalMs?: number;
  /** How many times to retry after HTTP 429. Default 4. */
  maxRetries?: number;
  random?: () => number;
  blocklist?: ReadonlySet<string>;
}

export class WikiClient {
  private fetchFn: typeof fetch;
  private sleep: (ms: number) => Promise<void>;
  private now: () => number;
  private minInterval: number;
  private maxRetries: number;
  private random: () => number;
  private blocklist: ReadonlySet<string>;
  private lastRequestAt = -Infinity;

  constructor(opts: ClientOptions = {}) {
    this.fetchFn = opts.fetchFn ?? ((...a) => fetch(...a));
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.now = opts.now ?? (() => Date.now());
    this.minInterval = opts.minIntervalMs ?? 1000;
    this.maxRetries = opts.maxRetries ?? 4;
    this.random = opts.random ?? Math.random;
    this.blocklist = opts.blocklist ?? new Set();
  }

  /** One API call, spaced at least minInterval after the previous one, with 429 backoff. */
  async request<T = ApiResponse>(
    params: Record<string, string>,
    target: { endpoint: string; base: Record<string, string> } = { endpoint: ENDPOINT, base: BASE_PARAMS },
  ): Promise<T> {
    const url = `${target.endpoint}?${new URLSearchParams({ ...target.base, ...params })}`;
    for (let attempt = 0; ; attempt++) {
      const wait = this.lastRequestAt + this.minInterval - this.now();
      if (wait > 0) await this.sleep(wait);
      this.lastRequestAt = this.now();

      const res = await this.fetchFn(url);
      if (res.status === 429) {
        if (attempt >= this.maxRetries) throw new Error("Wikipedia rate limit (429): giving up");
        const retryAfter = Number(res.headers.get("Retry-After"));
        const backoff = Number.isFinite(retryAfter) && retryAfter > 0
          ? retryAfter * 1000
          : 2000 * 2 ** attempt;
        // Push the next request out by the backoff.
        this.lastRequestAt = this.now() + backoff - this.minInterval;
        continue;
      }
      if (!res.ok) throw new Error(`Wikipedia API error: HTTP ${res.status}`);
      return (await res.json()) as T;
    }
  }

  /** Author and license for Commons files, one call for up to 50 names. Keyed by fileKey(). */
  async fetchCredits(fileNames: string[]): Promise<Map<string, Credit>> {
    const out = new Map<string, Credit>();
    const unique = [...new Set(fileNames)];
    for (let i = 0; i < unique.length; i += 50) {
      const data = await this.request<CommonsResponse>(
        {
          titles: unique.slice(i, i + 50).map((n) => `File:${n.replace(/_/g, " ")}`).join("|"),
          prop: "imageinfo",
          iiprop: "extmetadata|url",
        },
        {
          endpoint: COMMONS_ENDPOINT,
          base: { action: "query", format: "json", formatversion: "2", origin: "*" },
        },
      );
      for (const [k, v] of parseCredits(data)) out.set(k, v);
    }
    return out;
  }

  /** Random articles that have a usable image. Over-fetches since many have none. */
  async fetchRandom(limit = 20): Promise<Candidate[]> {
    const data = await this.request({
      generator: "random",
      grnnamespace: "0",
      grnlimit: String(Math.min(limit, 50)),
    });
    return toCandidates(data.query?.pages ?? [], this.blocklist);
  }

  /** Articles directly in one category (subcategories are not followed). */
  async fetchCategory(category: string, limit = 50): Promise<Candidate[]> {
    const data = await this.request({
      generator: "categorymembers",
      gcmtitle: category,
      gcmnamespace: "0",
      gcmtype: "page",
      gcmlimit: String(Math.min(limit, 50)),
    });
    return toCandidates(data.query?.pages ?? [], this.blocklist);
  }

  /**
   * A shuffled, de-duplicated pool for a theme. Themed pools gather every
   * category of the theme; chaos uses repeated random calls until `minSize`.
   */
  async fetchPool(theme: ThemeId, minSize = 20, lookalikes = false): Promise<Candidate[]> {
    if (lookalikes) return this.fetchLookalikePool(theme, minSize);
    const seen = new Set<number>();
    const pool: Candidate[] = [];
    const add = (cs: Candidate[]) => {
      for (const c of cs) {
        if (!seen.has(c.pageId)) {
          seen.add(c.pageId);
          pool.push(c);
        }
      }
    };

    if (isCustomTheme(theme)) return this.fetchCustomPool(theme, minSize);
    if (theme === "chaos") {
      // Bounded loop so a bad run cannot hammer the API.
      for (let i = 0; i < 10 && pool.length < minSize; i++) add(await this.fetchRandom(50));
    } else {
      for (const cat of themesJson[theme as keyof typeof themesJson].categories) add(await this.fetchCategory(cat));
    }
    return shuffle(pool, this.random);
  }

  /**
   * A player-chosen category. Broad ones ("Video games", "Computers") hold almost only
   * subcategories, so this walks down through them, a few random ones per level, until
   * there are enough images or the request budget runs out.
   */
  async fetchCustomPool(theme: CustomThemeId, minSize: number): Promise<Candidate[]> {
    const root = customCategoryTitle(theme);
    const target = minSize;
    const seen = new Set<number>();
    const visited = new Set<string>([root]);
    const pool: Candidate[] = [];
    let budget = CUSTOM_REQUEST_BUDGET;
    const started = this.now();
    const timeLeft = () => this.now() - started < CUSTOM_TIME_LIMIT_MS;
    const add = (cs: Candidate[]) => {
      for (const c of cs) {
        if (!seen.has(c.pageId)) {
          seen.add(c.pageId);
          pool.push(c);
        }
      }
    };
    const subcats = async (title: string): Promise<string[]> => {
      budget--;
      const r = await this.request<{ query?: { categorymembers?: { title: string }[] } }>(
        { list: "categorymembers", cmtitle: title, cmtype: "subcat", cmlimit: "50" },
        { endpoint: ENDPOINT, base: { action: "query", format: "json", formatversion: "2", origin: "*" } },
      );
      return (r.query?.categorymembers ?? []).map((m) => m.title).filter((t) => !SKIP_SUBCATEGORY.test(t));
    };

    let frontier = [root];
    for (let depth = 0; depth <= CUSTOM_MAX_DEPTH && frontier.length && budget > 0 && timeLeft(); depth++) {
      for (const title of frontier) {
        if (pool.length >= target || budget <= 0 || !timeLeft()) break;
        budget--;
        add(await this.fetchCategory(title));
      }
      if (pool.length >= target || depth === CUSTOM_MAX_DEPTH) break;
      const next: string[] = [];
      for (const title of frontier) {
        if (budget <= 0 || !timeLeft()) break;
        for (const sub of await subcats(title)) {
          if (!visited.has(sub)) {
            visited.add(sub);
            next.push(sub);
          }
        }
      }
      // A random handful per level: broad categories have dozens of subcategories.
      frontier = shuffle(next, this.random).slice(0, CUSTOM_PER_LEVEL);
    }

    if (pool.length < minSize) throw new Error(await this.explainSmallCategory(theme, pool.length, minSize));
    return shuffle(pool, this.random);
  }

  /** Why a custom category fell short: it doesn't exist (with suggestions) or is just small. */
  private async explainSmallCategory(theme: CustomThemeId, found: number, minSize: number): Promise<string> {
    const name = customName(theme);
    try {
      const info = await this.request<{ query?: { pages?: { missing?: boolean }[] } }>({
        titles: customCategoryTitle(theme),
        prop: "categoryinfo",
      });
      if (info.query?.pages?.[0]?.missing) {
        const found = await this.request<{ query?: { search?: { title: string }[] } }>(
          { list: "search", srsearch: name, srnamespace: "14", srlimit: "5" },
          { endpoint: ENDPOINT, base: { action: "query", format: "json", formatversion: "2", origin: "*" } },
        );
        const alts = (found.query?.search ?? []).map((r) => r.title.replace(/^Category:/, ""));
        return (
          `There is no Wikipedia category called "${name}".` +
          (alts.length ? ` Did you mean: ${alts.join(", ")}?` : " Check the spelling.")
        );
      }
    } catch {
      /* fall through to the generic message */
    }
    return (
      `Category "${name}" only has ${found} usable images, even after looking through its subcategories ` +
      `(need ${minSize}). The game only uses freely licensed images, and articles about video games, ` +
      `films, albums and brands usually have only non-free ones. Try a category of places, animals, ` +
      `people, objects or events.`
    );
  }

  /**
   * Decoys that resemble each other: images from one family of related categories
   * (e.g. only castles, or only nebulae). Tries up to 3 families, in random order.
   */
  async fetchLookalikePool(theme: ThemeId, minSize: number): Promise<Candidate[]> {
    if (theme === "chaos" || isCustomTheme(theme)) throw new Error("Lookalikes isn't available for this theme.");
    const groups: string[][] = (themesJson[theme as keyof typeof themesJson] as { lookalikes?: string[][] }).lookalikes ?? [];
    if (!groups.length) throw new Error("This theme has no lookalike groups yet.");
    let best = 0;
    for (const group of shuffle(groups, this.random).slice(0, 3)) {
      const seen = new Set<number>();
      const pool: Candidate[] = [];
      for (const cat of group) {
        for (const c of await this.fetchCategory(cat)) {
          if (!seen.has(c.pageId)) {
            seen.add(c.pageId);
            pool.push(c);
          }
        }
      }
      if (pool.length >= minSize) return shuffle(pool, this.random);
      best = Math.max(best, pool.length);
    }
    throw new Error(`Not enough lookalike images (found ${best}, need ${minSize}). Try again.`);
  }
}

let shared: WikiClient | undefined;
/** One client for the whole app so request spacing applies across features. */
export function getClient(): WikiClient {
  return (shared ??= new WikiClient({ blocklist: loadBlocklist() }));
}

/** Call after a report so the shared client skips that file in later matches. */
export function resetClient(): void {
  shared = undefined;
}

export { fileKey };

/** A family of related categories, tried in random order until one yields enough images. */
export interface Lookalikes {
  groups: string[][];
}

export function shuffle<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
