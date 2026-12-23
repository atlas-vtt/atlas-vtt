import { paintVellum } from '../../imageProcessing/vellum';
import { vellumHue } from '../../tokenLooks/lookVellum';
import type { Vellum } from '../../tokenLooks/lookTypes';

/** A swatch's vellum is painted at twice its 20 px, for screens of twice the density. */
const SWATCH_SIDE = 40;

const swatches = new Map<string, string>();

/**
 * A swatch's picture of vellum in `vellum`'s colour (the art's own reads as the vellum's own warm tone), painted
 * as a token's is, once per colour and kept: a few milliseconds each.
 */
export function vellumSwatch(vellum: Vellum, doc: Document = activeDocument): string {
  const key = String(vellum);
  let url = swatches.get(key);
  if (url !== undefined) return url;
  const hue = vellum === true ? null : vellumHue(vellum);
  const canvas = doc.createElement('canvas');
  canvas.width = SWATCH_SIDE;
  canvas.height = SWATCH_SIDE;
  canvas.getContext('2d')?.putImageData(new ImageData(paintVellum(SWATCH_SIDE, hue, `swatch:${key}`), SWATCH_SIDE, SWATCH_SIDE), 0, 0);
  url = canvas.toDataURL('image/png');
  swatches.set(key, url);
  return url;
}
