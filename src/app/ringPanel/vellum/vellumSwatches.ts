import { paintVellum, TINT } from '../../imageProcessing/vellum';
import { vellumDye } from '../../tokenLooks/lookVellum';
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
  const dye = vellum === true ? { hue: null, tint: 1 } : vellumDye(vellum);
  const canvas = doc.createElement('canvas');
  canvas.width = SWATCH_SIDE;
  canvas.height = SWATCH_SIDE;
  const ctx = typeof ImageData === 'undefined' ? null : canvas.getContext('2d');
  // Without a canvas to paint on (a test's document) the swatch shows its plain colour.
  if (!ctx) return '';
  const [colour, tint] = 'rgb' in dye ? [dye.rgb, TINT] : [dye.hue, dye.tint * TINT];
  ctx.putImageData(new ImageData(paintVellum(SWATCH_SIDE, colour, `swatch:${key}`, null, tint), SWATCH_SIDE, SWATCH_SIDE), 0, 0);
  url = canvas.toDataURL('image/png');
  swatches.set(key, url);
  return url;
}
