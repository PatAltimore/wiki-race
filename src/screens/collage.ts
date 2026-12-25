import { layoutCollage, type Arrangement } from "../game/collage";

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
  // The picture positions are decided once per round. When the space changes height (a banner
  // appears, the browser bar slides away) the pictures are only rescaled, never rearranged.
  // A change of width (rotating the phone) is a new layout and is allowed to rearrange.
  let arrangement: Arrangement | undefined;
  let laidOutWidth = 0;

  const layout = () => {
    if (!feed.isConnected || !feed.classList.contains("collage")) return ro.disconnect(); // the reveal screen replaced it
    const cs = getComputedStyle(feed);
    const w = feed.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const h = feed.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    const sameWidth = Math.abs(w - laidOutWidth) < 2;
    const c = layoutCollage(aspects, w, h, GAP, 10, sameWidth ? arrangement : undefined);
    if (!sameWidth || !arrangement) {
      arrangement = c.arrangement ?? undefined;
      laidOutWidth = w;
    }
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
