import type { RenderedImage } from '../../source/pdfTypes';
import type { FindFigure, Mask, SettleEdges } from '../cutOut';
import type { Stroke } from './cutProtocol';

/** Interim steps until `figure/` and `edges/` are merged: what the page does not say for certain counts as the figure. */

export const findFigure: FindFigure = ({ width, height }) => Promise.resolve({ width, height, data: new Uint8Array(width * height).fill(255) });

export function steerFigure(_image: RenderedImage, likely: Mask, strokes: readonly Stroke[]): Mask {
  const { width, height } = likely;
  const data = likely.data.slice();
  for (const { keep, radius, points } of strokes) {
    for (let at = 0; at + 1 < points.length; at += 2) {
      const [px, py] = [points[at]!, points[at + 1]!];
      for (let y = Math.max(0, Math.floor(py - radius)); y <= Math.min(height - 1, py + radius); y++) {
        for (let x = Math.max(0, Math.floor(px - radius)); x <= Math.min(width - 1, px + radius); x++) {
          if (Math.hypot(x - px, y - py) <= radius) data[y * width + x] = keep ? 255 : 0;
        }
      }
    }
  }
  return { width, height, data };
}

export const settleEdges: SettleEdges = (bare, likely, known) => {
  const rgba = bare.rgba.slice();
  for (let at = 0; at < known.data.length; at++) rgba[at * 4 + 3] = known.data[at] === 0 ? 0 : likely.data[at]!;
  return { ...bare, rgba };
};
