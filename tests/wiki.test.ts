// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import random from "./fixtures/random.json";
import category from "./fixtures/category.json";
import { isBadFileName, toCandidates } from "../src/wiki/filter";
import { WikiClient, shuffle } from "../src/wiki/api";
import type { ApiPage } from "../src/wiki/types";

const randomPages = random.query.pages as ApiPage[];
const categoryPages = category.query.pages as ApiPage[];

describe("isBadFileName", () => {
  it.each([
    "Elongated_circle_210.svg",
    "Flag_of_France.png",
    "Giraffe_locator_map.png",
    "Coat_of_arms_of_Spain.jpg",
    "Acme_logo.png",
    "Network_diagram.png",
    "Location_of_Paris.png",
  ])("rejects %s", (n) => expect(isBadFileName(n)).toBe(true));

  it.each([
    "Giraffe_Mikumi_National_Park.jpg",
    "Train_arrives_at_Harrogate_(geograph_6979616).jpg",
    "Laura_Hottenrott_Köln_Marathon.jpg",
    "Mapleleaf_tree.jpg", // "map" only inside a longer word
  ])("accepts %s", (n) => expect(isBadFileName(n)).toBe(false));
});

describe("toCandidates (saved random response)", () => {
  const out = toCandidates(randomPages);

  it("drops pages without an image", () => {
    expect(out.find((c) => c.title === "Cornallis")).toBeUndefined();
    expect(out.every((c) => c.thumbUrl.startsWith("https://"))).toBe(true);
  });

  it("drops svg / map-like file names", () => {
    expect(out.find((c) => c.title === "Kentucky Route 210")).toBeUndefined();
  });

  it("keeps good pages with mapped fields", () => {
    const c = out.find((c) => c.title === "Nucleoid")!;
    expect(c.fileName).toBe("Subhash_nucleoid_01.png");
    expect(c.pageId).toBe(805665);
  });

  it("applies the blocklist case-insensitively", () => {
    const blocked = toCandidates(randomPages, new Set(["subhash_nucleoid_01.PNG"]));
    expect(blocked.find((c) => c.title === "Nucleoid")).toBeUndefined();
    expect(blocked.length).toBe(out.length - 1);
  });
});

describe("toCandidates (disambiguation)", () => {
  it("drops disambiguation pages even when they have an image", () => {
    const page: ApiPage = {
      pageid: 1,
      title: "Mercury (disambiguation)",
      pageimage: "Mercury.jpg",
      thumbnail: { source: "https://upload.wikimedia.org/x.jpg", width: 400, height: 300 },
      pageprops: { disambiguation: "" },
    };
    expect(toCandidates([page])).toEqual([]);
  });
});

describe("toCandidates (saved category response)", () => {
  it("returns candidates for a themed category", () => {
    const out = toCandidates(categoryPages);
    expect(out.length).toBeGreaterThan(0);
    expect(out.every((c) => c.title && c.fileName)).toBe(true);
  });
});

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers });
}

/** A client with a fake clock: sleeping advances time instantly. */
function fakeClient(responses: Response[], extra: Record<string, unknown> = {}) {
  let t = 0;
  const calls: { url: string; at: number }[] = [];
  const sleeps: number[] = [];
  const client = new WikiClient({
    now: () => t,
    sleep: async (ms) => {
      sleeps.push(ms);
      t += ms;
    },
    fetchFn: (async (url: string) => {
      calls.push({ url, at: t });
      const r = responses.shift();
      if (!r) throw new Error("no more fake responses");
      return r;
    }) as unknown as typeof fetch,
    ...extra,
  });
  return { client, calls, sleeps };
}

describe("WikiClient", () => {
  it("builds a random query with origin=*, thumbnails and no pilicense", async () => {
    const { client, calls } = fakeClient([jsonResponse(random)]);
    const out = await client.fetchRandom(20);
    const u = new URL(calls[0].url);
    expect(u.searchParams.get("generator")).toBe("random");
    expect(u.searchParams.get("origin")).toBe("*");
    expect(u.searchParams.get("grnlimit")).toBe("20");
    expect(u.searchParams.get("pithumbsize")).toBe("400");
    expect(u.searchParams.has("pilicense")).toBe(false);
    expect(out.length).toBe(toCandidates(randomPages).length);
  });

  it("builds a categorymembers query", async () => {
    const { client, calls } = fakeClient([jsonResponse(category)]);
    await client.fetchCategory("Category:Big cats");
    const u = new URL(calls[0].url);
    expect(u.searchParams.get("generator")).toBe("categorymembers");
    expect(u.searchParams.get("gcmtitle")).toBe("Category:Big cats");
  });

  it("waits at least 1 second between calls", async () => {
    const { client, calls } = fakeClient([jsonResponse(random), jsonResponse(random)]);
    await client.fetchRandom();
    await client.fetchRandom();
    expect(calls[1].at - calls[0].at).toBeGreaterThanOrEqual(1000);
  });

  it("backs off on 429 using Retry-After, then succeeds", async () => {
    const { client, calls } = fakeClient([
      jsonResponse({}, 429, { "Retry-After": "7" }),
      jsonResponse(random),
    ]);
    const out = await client.fetchRandom();
    expect(out.length).toBeGreaterThan(0);
    expect(calls).toHaveLength(2);
    expect(calls[1].at - calls[0].at).toBeGreaterThanOrEqual(7000);
  });

  it("uses exponential backoff when Retry-After is missing", async () => {
    const { client, calls } = fakeClient([
      jsonResponse({}, 429),
      jsonResponse({}, 429),
      jsonResponse(random),
    ]);
    await client.fetchRandom();
    const gap1 = calls[1].at - calls[0].at;
    const gap2 = calls[2].at - calls[1].at;
    expect(gap1).toBeGreaterThanOrEqual(2000);
    expect(gap2).toBeGreaterThanOrEqual(4000);
  });

  it("gives up after maxRetries", async () => {
    const { client } = fakeClient(
      Array.from({ length: 3 }, () => jsonResponse({}, 429, { "Retry-After": "1" })),
      { maxRetries: 2 },
    );
    await expect(client.fetchRandom()).rejects.toThrow(/429/);
  });

  it("throws on other HTTP errors", async () => {
    const { client } = fakeClient([jsonResponse({}, 500)]);
    await expect(client.fetchRandom()).rejects.toThrow(/500/);
  });

  it("fetchPool for a theme de-duplicates across categories", async () => {
    // food has several categories; return the same page set for each.
    const { client, calls } = fakeClient(Array.from({ length: 6 }, () => jsonResponse(category)));
    const pool = await client.fetchPool("food");
    expect(calls.length).toBe(6);
    expect(new Set(pool.map((c) => c.pageId)).size).toBe(pool.length);
    expect(pool.length).toBe(toCandidates(categoryPages).length);
  });

  it("fetchPool for chaos stops once the pool is big enough", async () => {
    const { client, calls } = fakeClient([jsonResponse(random), jsonResponse(random)]);
    const pool = await client.fetchPool("chaos", 3);
    expect(calls.length).toBe(1);
    expect(pool.length).toBeGreaterThanOrEqual(3);
  });
});

describe("shuffle", () => {
  it("keeps all items and does not mutate the input", () => {
    const input = [1, 2, 3, 4, 5];
    const out = shuffle(input, () => 0.3);
    expect([...out].sort()).toEqual(input);
    expect(input).toEqual([1, 2, 3, 4, 5]);
  });
});

import { fileKey, parseCredits, type CommonsResponse } from "../src/wiki/commons";
import { loadBlocklist, addToBlocklist } from "../src/wiki/blocklist";

describe("parseCredits", () => {
  const data: CommonsResponse = {
    query: {
      pages: [
        {
          title: "File:Giraffe Mikumi.jpg",
          imageinfo: [
            {
              descriptionurl: "https://commons.wikimedia.org/wiki/File:Giraffe_Mikumi.jpg",
              extmetadata: {
                Artist: { value: '<a href="//x">Jane <b>Doe</b></a><script>alert(1)</script>' },
                LicenseShortName: { value: "CC BY-SA 4.0" },
                LicenseUrl: { value: "https://creativecommons.org/licenses/by-sa/4.0" },
              },
            },
          ],
        },
        { title: "File:Gone.jpg", missing: true },
        {
          title: "File:Odd.jpg",
          imageinfo: [{ extmetadata: { LicenseUrl: { value: "javascript:alert(1)" } } }],
        },
      ],
    },
  };
  const credits = parseCredits(data);

  it("strips HTML from the author and keys by normalized name", () => {
    const c = credits.get(fileKey("Giraffe_Mikumi.jpg"))!;
    expect(c.author).toMatch(/^Jane Doe/);
    expect(c.author).not.toContain("<");
    expect(c.license).toBe("CC BY-SA 4.0");
    expect(c.filePageUrl).toContain("commons.wikimedia.org");
  });

  it("skips missing files", () => {
    expect(credits.has(fileKey("Gone.jpg"))).toBe(false);
  });

  it("falls back for missing fields and never keeps non-http links", () => {
    const c = credits.get(fileKey("Odd.jpg"))!;
    expect(c.author).toBe("Unknown author");
    expect(c.licenseUrl).toBe("");
    expect(c.filePageUrl).toBe("https://commons.wikimedia.org/wiki/File:Odd.jpg");
  });
});

describe("fetchCredits", () => {
  it("queries Commons with File: titles and extmetadata", async () => {
    let seen = "";
    const client = new WikiClient({
      sleep: async () => {},
      fetchFn: (async (u: string) => {
        seen = u;
        return new Response(JSON.stringify({ query: { pages: [] } }));
      }) as unknown as typeof fetch,
    });
    await client.fetchCredits(["A_b.jpg", "A_b.jpg", "C.png"]);
    const u = new URL(seen);
    expect(u.host).toBe("commons.wikimedia.org");
    expect(u.searchParams.get("iiprop")).toContain("extmetadata");
    expect(u.searchParams.get("titles")).toBe("File:A b.jpg|File:C.png");
    expect(u.searchParams.get("origin")).toBe("*");
  });
});

describe("blocklist", () => {
  it("persists reported files", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
    expect(loadBlocklist().size).toBe(0);
    addToBlocklist("X.jpg");
    addToBlocklist("Y.jpg");
    expect([...loadBlocklist()].sort()).toEqual(["X.jpg", "Y.jpg"]);
  });
});
