import { rectArea, type Rect } from '../../geometry/rect';
import type { RenderedImage } from '../../source/pdfTypes';
import { outside } from './outside';
import type { PageDrawing } from './pageDrawing';

/** An opaque placement may already include the paper beneath it. Only trust matches connected to
 * the exterior: a white shirt may also match a light patch of paper. */
export function paperDifference(result: PageDrawing, paper: RenderedImage, box: Rect): PageDrawing {
  const { width, height, rgba } = result.bare;
  const ink = new Uint8Array(width * height);
  const known = result.known.data;
  for (let y = box[1]; y < box[3]; y++) {
    for (let x = box[0]; x < box[2]; x++) {
      const i = y * width + x;
      const at = i * 4;
      for (let c = at; c < at + 3; c++) {
        if (Math.abs(rgba[c]! - paper.rgba[c]!) > 6) ink[i] = 1;
      }
    }
  }
  const open = outside(ink, width, height, 0);
  let matches = 0;
  for (let i = 0; i < open.length; i++) if (known[i] && open[i]) matches++;
  if (matches < rectArea(box) * 0.12) return result;
  for (let i = 0; i < open.length; i++) if (open[i]) known[i] = 0;
  return { ...result, source: 'ground' };
}
