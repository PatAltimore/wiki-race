/**
 * Before round 1 everyone gets a scroll through all the images, so they can see what's
 * in the feed. About 360 ms per image, within these limits.
 */
export function previewMsFor(images: number): number {
  return Math.min(18_000, Math.max(7500, images * 360));
}
