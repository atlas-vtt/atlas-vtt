import type { RenderedImage } from '../../source/pdfTypes';

/** A separate shadow or glow has little or no solid core. A second figure or a splatter plate
 * does. Check the actual coverage since opacity can live in either the group or the mask. */
export function softLayer({ rgba }: RenderedImage, figure: RenderedImage): boolean {
  let visible = 0;
  let solid = 0;
  let soft = 0;
  let overlap = 0;
  for (let at = 3; at < rgba.length; at += 4) {
    const alpha = rgba[at]!;
    if (alpha <= 8) continue;
    visible++;
    if (figure.rgba[at]! > 32) overlap++;
    if (alpha >= 208) solid++;
    if (alpha < 144) soft++;
  }
  return overlap > visible * 0.1 && solid < visible * 0.02 && soft > visible * 0.75;
}
