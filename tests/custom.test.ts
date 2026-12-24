import { describe, expect, it } from "vitest";
import { customCategoryTitle, customId, escapeHtml, isCustomTheme, normalizeCategory, xpKey } from "../src/wiki/custom";
import { WikiClient, themeLabel } from "../src/wiki/api";
import { isUnlocked, getMode } from "../src/game/levels";

describe("custom category names", () => {
  it("cleans what players type", () => {
    expect(normalizeCategory("  category:castles_in  wales ")).toBe("Castles in wales");
    expect(customId("Castles in Wales")).toBe("cat:Castles in Wales");
    expect(customCategoryTitle("cat:Castles in Wales")).toBe("Category:Castles in Wales");
  });
  it("rejects empty, long and markup-like names", () => {
    for (const bad of ["", "   ", "Category:", "<script>", "a|b", "x".repeat(101), "a{b}"]) {
      expect(customId(bad)).toBeNull();
    }
  });
  it("recognises only well-formed custom ids", () => {
    expect(isCustomTheme("cat:Birds of Chile")).toBe(true);
    expect(isCustomTheme("cat:<img>")).toBe(false);
    expect(isCustomTheme("cat:")).toBe(false);
    expect(isCustomTheme("space")).toBe(false);
  });
  it("labels, shares XP and escapes", () => {
    expect(themeLabel("cat:Birds of Chile")).toBe("Birds of Chile");
    expect(xpKey("cat:A")).toBe("custom");
    expect(xpKey("space")).toBe("space");
    expect(escapeHtml(`<b>"&'`)).toBe("&lt;b&gt;&quot;&amp;&#39;");
  });
  it("has no lookalikes mode", () => {
    expect(isUnlocked(getMode("lookalikes"), 5, "cat:A")).toBe(false);
    expect(isUnlocked(getMode("easy"), 1, "cat:A")).toBe(true);
  });
});

describe("custom pools", () => {
  const page = (id: number) => ({
    pageid: id,
    title: `T${id}`,
    pageimage: `F${id}.jpg`,
    thumbnail: { source: "https://upload.wikimedia.org/x.jpg", width: 400, height: 400 },
  });
  const json = (o: unknown) => new Response(JSON.stringify(o));
  const make = (direct: number, subs: string[], perSub: number) => {
    const urls: string[] = [];
    const client = new WikiClient({
      sleep: async () => {},
      fetchFn: (async (u: string) => {
        urls.push(u);
        if (u.includes("cmtype=subcat")) return json({ query: { categorymembers: subs.map((title) => ({ title })) } });
        const n = u.includes("gcmtitle=Category%3AParent") ? direct : perSub;
        const base = u.includes("Parent") ? 0 : 1000 * urls.length;
        return json({ query: { pages: Array.from({ length: n }, (_, i) => page(base + i + 1)) } });
      }) as unknown as typeof fetch,
    });
    return { client, urls };
  };

  it("uses the category's own articles when there are enough", async () => {
    const { client, urls } = make(25, ["Category:Sub"], 10);
    const pool = await client.fetchPool("cat:Parent", 20);
    expect(pool).toHaveLength(25);
    expect(urls.some((u) => u.includes("subcat"))).toBe(false);
  });
  it("falls back to subcategories for a parent category", async () => {
    const { client } = make(3, ["Category:A", "Category:B"], 10);
    const pool = await client.fetchPool("cat:Parent", 20);
    expect(pool.length).toBeGreaterThanOrEqual(20);
  });
  it("explains when a category is too small or missing", async () => {
    const { client } = make(2, [], 0);
    await expect(client.fetchPool("cat:Parent", 20)).rejects.toThrow(/only has 2 usable images/);
  });

  it("walks down through several levels of subcategories for broad categories", async () => {
    // Root and "by X" categories have no pages; only the third level has images.
    const tree: Record<string, string[]> = {
      "Category:Broad": ["Category:Broad by A", "Category:Broad by B"],
      "Category:Broad by A": ["Category:Broad A one"],
      "Category:Broad by B": [],
      "Category:Broad A one": ["Category:Leaf"],
      "Category:Leaf": [],
    };
    const calls: string[] = [];
    const client = new WikiClient({
      sleep: async () => {},
      fetchFn: (async (u: string) => {
        const q = new URL(u).searchParams;
        if (q.get("cmtype") === "subcat") {
          calls.push(`subs ${q.get("cmtitle")}`);
          return json({ query: { categorymembers: (tree[q.get("cmtitle")!] ?? []).map((title) => ({ title })) } });
        }
        const t = q.get("gcmtitle")!;
        calls.push(`pages ${t}`);
        const n = t === "Category:Leaf" ? 25 : 0;
        return json({ query: { pages: Array.from({ length: n }, (_, i) => page(i + 1)) } });
      }) as unknown as typeof fetch,
    });
    const pool = await client.fetchPool("cat:Broad", 20);
    expect(pool).toHaveLength(25);
    expect(calls).toContain("pages Category:Leaf");
  });

  it("skips maintenance subcategories", async () => {
    const asked: string[] = [];
    const client = new WikiClient({
      sleep: async () => {},
      fetchFn: (async (u: string) => {
        const q = new URL(u).searchParams;
        if (q.get("cmtype") === "subcat") {
          return json({ query: { categorymembers: [{ title: "Category:Broad stubs" }, { title: "Category:Broad templates" }, { title: "Category:Real" }] } });
        }
        asked.push(q.get("gcmtitle")!);
        return json({ query: { pages: q.get("gcmtitle") === "Category:Real" ? Array.from({ length: 30 }, (_, i) => page(i + 1)) : [] } });
      }) as unknown as typeof fetch,
    });
    await client.fetchPool("cat:Broad", 20);
    expect(asked).toEqual(["Category:Broad", "Category:Real"]);
  });

  it("suggests real categories when the name doesn't exist", async () => {
    const client = new WikiClient({
      sleep: async () => {},
      fetchFn: (async (u: string) => {
        const q = new URL(u).searchParams;
        if (q.get("prop") === "categoryinfo") return json({ query: { pages: [{ title: "Category:Celebs", missing: true }] } });
        if (q.get("list") === "search") {
          return json({ query: { search: [{ title: "Category:Celebrity chefs" }, { title: "Category:Celebrity families" }] } });
        }
        return json({ query: { pages: [], categorymembers: [] } });
      }) as unknown as typeof fetch,
    });
    await expect(client.fetchPool("cat:Celebs", 20)).rejects.toThrow(
      /no Wikipedia category called "Celebs".*Did you mean: Celebrity chefs, Celebrity families\?/,
    );
  });
});

import themesJson from "../src/wiki/themes.json";
import { THEME_IDS } from "../src/wiki/api";

describe("built-in themes", () => {
  it("lists Gaming with free-image categories only", () => {
    expect(THEME_IDS).toContain("gaming");
    expect(themeLabel("gaming")).toBe("Gaming");
    expect(themesJson.gaming.categories.length).toBeGreaterThanOrEqual(3);
    for (const g of themesJson.gaming.lookalikes) expect(g.length).toBeGreaterThan(0);
  });
});
