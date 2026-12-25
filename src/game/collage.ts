/**
 * Collage layout for Grid style: every picture at its own aspect ratio, uncropped (within
 * limits), all on one screen. Pictures are laid out in rows that each fill the width; the
 * arrangement (which pictures share a row, and in what order) is whichever makes the
 * SMALLEST picture as big as possible, so none gets squeezed into a sliver. Pure maths,
 * so it can be tested.
 */

export interface CollageTile {
  /** Index into the aspect list you passed in. */
  index: number;
  w: number;
  h: number;
}
export interface CollageRow {
  tiles: CollageTile[];
  w: number;
  h: number;
}
/** Which pictures sit in which row, in what order: what a layout search decides. */
export interface Arrangement {
  order: number[];
  /** End position (exclusive, into `order`) of each row. */
  cuts: number[];
}
export interface Collage {
  rows: CollageRow[];
  arrangement: Arrangement | null;
  /** Area of the smallest picture: what the arrangement is chosen to maximise. */
  area: number;
}

/** Very wide or tall pictures are cropped a little rather than letting one take over the screen. */
export const MIN_ASPECT = 0.4;
export const MAX_ASPECT = 2.5;
const MAX_ROWS = 7;

const clampAspect = (a: number) => Math.min(MAX_ASPECT, Math.max(MIN_ASPECT, Number.isFinite(a) && a > 0 ? a : 1));

/** Small deterministic generator, so a resize doesn't reshuffle the pictures. */
function lcg(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function shuffled(n: number, rnd: () => number): number[] {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Lay the pictures out. Pass the `arrangement` from an earlier call to keep every picture in
 * the same place and only rescale (e.g. when the space shrinks a little): no re-search.
 */
export function layoutCollage(
  aspects: readonly number[],
  width: number,
  height: number,
  gap = 6,
  tries = 10,
  keep?: Arrangement,
): Collage {
  const n = aspects.length;
  if (!n || width <= 0 || height <= 0) return { rows: [], arrangement: null, area: 0 };
  const asp = aspects.map(clampAspect);
  let best: { order: number[]; cuts: number[]; area: number; total: number; s: number } | null = null;

  const orders = [Array.from({ length: n }, (_, i) => i)];
  const rnd = lcg(n * 7919 + 13);
  for (let t = 1; t < tries; t++) orders.push(shuffled(n, rnd));

  if (keep && keep.order.length === n && keep.cuts[keep.cuts.length - 1] === n) {
    // Same arrangement, new size: work out only the scale.
    let sumH = 0;
    let start = 0;
    for (const end of keep.cuts) {
      const idx = keep.order.slice(start, end);
      sumH += (width - gap * (idx.length - 1)) / idx.reduce((sum, i) => sum + asp[i], 0);
      start = end;
    }
    const free = height - gap * (keep.cuts.length - 1);
    if (free > 0) best = { order: keep.order, cuts: keep.cuts, area: 0, total: 0, s: Math.min(1, free / sumH) };
  }

  for (const order of best ? [] : orders) {
    const prefix = [0];
    for (const i of order) prefix.push(prefix[prefix.length - 1] + asp[i]);
    const cuts: number[] = [];
    // Every way to split the order into consecutive rows (up to MAX_ROWS of them).
    const go = (start: number, sumH: number, base: number, smallest: number): void => {
      const rowsSoFar = cuts.length;
      if (start === n) {
        const free = height - gap * (rowsSoFar - 1);
        if (free <= 0) return;
        const s = Math.min(1, free / sumH);
        const area = s * s * smallest; // the smallest picture, once scaled to fit
        const total = s * s * base;
        if (!best || area > best.area * 1.0001 || (area > best.area * 0.9999 && total > best.total)) {
          best = { order, cuts: [...cuts], area, total, s };
        }
        return;
      }
      if (rowsSoFar >= MAX_ROWS) return;
      let minAsp = Infinity;
      for (let end = start + 1; end <= n; end++) {
        minAsp = Math.min(minAsp, asp[order[end - 1]]);
        const A = prefix[end] - prefix[start];
        const avail = width - gap * (end - start - 1);
        if (avail <= 0) break;
        const rowH = avail / A;
        cuts.push(end);
        go(end, sumH + rowH, base + (avail * avail) / A, Math.min(smallest, minAsp * rowH * rowH));
        cuts.pop();
      }
    };
    go(0, 0, 0, Infinity);
  }
  if (!best) return { rows: [], arrangement: null, area: 0 };

  const { order, cuts, s, area } = best as { order: number[]; cuts: number[]; area: number; s: number };
  const rows: CollageRow[] = [];
  let start = 0;
  for (const end of cuts) {
    const idx = order.slice(start, end);
    const A = idx.reduce((sum, i) => sum + asp[i], 0);
    const avail = width - gap * (idx.length - 1);
    const h = (avail / A) * s;
    const tiles = idx.map((i) => ({ index: i, w: asp[i] * (avail / A) * s, h }));
    rows.push({ tiles, w: tiles.reduce((sum, t) => sum + t.w, 0) + gap * (idx.length - 1), h });
    start = end;
  }
  return { rows, arrangement: { order, cuts }, area };
}
