import type { Rect } from '../../geometry/rect';
import type { RenderedImage } from '../../source/pdfTypes';
import { paperColour } from '../../source/pictureBackdrop';
import { outside } from './outside';
import type { PageDrawing } from './pageDrawing';

function fillInk(art: RenderedImage, bare: RenderedImage): void {
  const { rgba, width, height } = art;
  const ink = new Uint8Array(width * height);
  for (let i = 0; i < ink.length; i++) if (rgba[4 * i + 3]! >= 96) ink[i] = 1;
  const open = outside(ink, width, height, Math.max(1, Math.round(Math.min(width, height) / 250)));
  const paper = paperColour(art, bare) ?? [255, 255, 255];
  for (let i = 0; i < open.length; i++) {
    if (open[i]) continue;
    if (ink[i] && (open[i - 1] || open[i + 1] || open[i - width] || open[i + width])) continue;
    const at = i * 4;
    const alpha = rgba[at + 3]! / 255;
    for (let c = 0; c < 3; c++) rgba[at + c] = rgba[at + c]! * alpha + paper[c]! * (1 - alpha);
    rgba[at + 3] = 255;
  }
}

/** Ignore empty margins outside the placement. Many mask streams are solid rectangles, or
 * taper only at the four sides of a painting, and give no evidence of a figure's silhouette.
 * `bare` may be supplied lazily so fine-cut imports skip rendering the page background when unnecessary. */
export function storedArt(art: RenderedImage, bare: RenderedImage | (() => RenderedImage), box: Rect, skipBare = false): PageDrawing | null {
  const { width, height, rgba } = art;
  let clear = 0;
  let seen = 0;
  let solid = 0;
  let dark = 0;
  let light = 0;
  let grey = 0;
  let partial = 0;
  for (let y = box[1] + 1; y < box[3] - 1; y++) {
    for (let x = box[0] + 1; x < box[2] - 1; x++) {
      const at = (y * width + x) * 4;
      const a = rgba[at + 3]!;
      seen++;
      if (a < 16) clear++;
      if (a > 0 && a < 250) partial++;
      if (a < 128) continue;
      solid++;
      if (Math.max(rgba[at]!, rgba[at + 1]!, rgba[at + 2]!) - Math.min(rgba[at]!, rgba[at + 1]!, rgba[at + 2]!) < 12) grey++;
      if (Math.max(rgba[at]!, rgba[at + 1]!, rgba[at + 2]!) < 85) dark++;
      if (Math.min(rgba[at]!, rgba[at + 1]!, rgba[at + 2]!) > 235) light++;
    }
  }
  if (!seen || (!solid && !partial) || (clear < seen * 0.02 && partial < seen * 0.02)) return null;
  const needsInk = grey > solid * 0.98 && dark > solid * 0.5 && clear > seen * 0.2;
  const resolvedBare = !needsInk && skipBare ? art : typeof bare === 'function' ? bare() : bare;
  if (needsInk) fillInk(art, resolvedBare);
  // A loose white clipping path around a drawing still needs the white removed.
  if (light > solid * 0.85 && clear < seen * 0.1) return null;
  const data = new Uint8Array(width * height);
  for (let i = 0; i < data.length; i++) {
    const alpha = rgba[4 * i + 3]!;
    data[i] = alpha === 255 || alpha === 0 ? alpha : 128;
  }
  return { source: 'stored', art, bare: resolvedBare, known: { width, height, data } };
}
