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
});
