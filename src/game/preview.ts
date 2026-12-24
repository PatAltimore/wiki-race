/**
 * Before round 1 everyone gets a quick scroll through all the images, so they can
 * see what's in the feed. About 120 ms per image, within these limits.
 */
export function previewMsFor(images: number): number {
  return Math.min(6000, Math.max(2500, images * 120));
}
