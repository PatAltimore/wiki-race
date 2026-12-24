import { layoutCollage } from "../game/collage";

/**
 * Put `tiles` into rows inside `feed` so every picture shows at its own shape and the whole
 * set fits the space without scrolling. Re-lays out when the space changes (rotation, resize).
 * `aspects[i]` is width / height of tile i's picture.
 */
export function mountCollage(feed: HTMLElement, tiles: HTMLElement[], aspects: number[]): void {
  const holder = document.createElement("div");
  holder.className = "collage-rows";
  feed.append(holder);
  const GAP = 6;

  const layout = () => {
    if (!feed.isConnected || !feed.classList.contains("collage")) return ro.disconnect(); // the reveal screen replaced it
    const cs = getComputedStyle(feed);
    const w = feed.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const h = feed.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    const c = layoutCollage(aspects, w, h, GAP);
    holder.replaceChildren();
    for (const row of c.rows) {
      const div = document.createElement("div");
      div.className = "crow";
      div.style.height = `${Math.floor(row.h)}px`;
      for (const t of row.tiles) {
        const tile = tiles[t.index];
        tile.style.width = `${Math.floor(t.w)}px`;
        tile.style.height = `${Math.floor(t.h)}px`;
        div.append(tile);
      }
      holder.append(div);
    }
  };
  const ro = new ResizeObserver(layout);
  ro.observe(feed);
  layout();
}
