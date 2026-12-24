import { describe, expect, it } from "vitest";
import themesJson from "../src/wiki/themes.json";
import { THEME_IDS, themeLabel } from "../src/wiki/api";
import { escapeHtml } from "../src/html";

describe("built-in themes", () => {
  it("lists Gaming with free-image categories only", () => {
    expect(THEME_IDS).toContain("gaming");
    expect(themeLabel("gaming")).toBe("Gaming");
    expect(themesJson.gaming.categories.length).toBeGreaterThanOrEqual(3);
    for (const g of themesJson.gaming.lookalikes) expect(g.length).toBeGreaterThan(0);
  });
  it("still labels a removed custom theme from an old saved challenge", () => {
    expect(themeLabel("cat:Castles in Wales" as never)).toBe("Castles in Wales");
  });
  it("escapes text for HTML", () => {
    expect(escapeHtml(`<b>"&'`)).toBe("&lt;b&gt;&quot;&amp;&#39;");
  });
});
