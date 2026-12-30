import type { CutClient } from '../../src/cutOut/work/CutClient';
import type { CutRequest } from '../../src/cutOut/work/cutProtocol';
import { figureArea } from '../../src/cutOut/work/squarePlace';
import type { Rect } from '../../src/geometry/rect';
import { PAGE } from '../ui/pageTurnScene';

/** A figure cut out of a square: a disc in its middle this much of its side in radius, with a spear past the square. */
export const DISC = 0.3;

/** The art's longer side, as `CutOuts` asks for it. */
const SIDE = 1024;

/** Paints the figure of `rect`, and the user's strokes over it as the cutter takes them in. */
function painted({ key, strokes }: CutRequest): ImageBitmap {
  const rect = (key.split('|')[3] ?? '').split(',').map(Number) as unknown as Rect;
  const area = figureArea(rect, PAGE);
  const scale = SIDE / Math.max(area[2] - area[0], area[3] - area[1]);
  const canvas = new OffscreenCanvas(Math.round((area[2] - area[0]) * scale), Math.round((area[3] - area[1]) * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('no canvas');
  const side = rect[2] - rect[0];
  const [x, y] = [((rect[0] + rect[2]) / 2 - area[0]) * scale, ((rect[1] + rect[3]) / 2 - area[1]) * scale];
  context.fillStyle = 'rgb(200 30 30)';
  context.beginPath();
  context.arc(x, y, side * DISC * scale, 0, 2 * Math.PI);
  context.fill();
  context.lineCap = 'round';
  context.lineJoin = 'round';
  for (const { keep, radius, points } of strokes) {
    context.globalCompositeOperation = keep ? 'source-over' : 'destination-out';
    context.strokeStyle = 'rgb(200 30 30)';
    context.lineWidth = radius * 2;
    context.beginPath();
    context.moveTo(points[0] ?? 0, points[1] ?? 0);
    for (let at = 0; at + 1 < points.length; at += 2) context.lineTo(points[at] ?? 0, points[at + 1] ?? 0);
    context.stroke();
  }
  return canvas.transferToImageBitmap();
}

/** A figure cutter that finds a disc in every square, `ms` after it is asked. */
export function drawnFigures(ms = 0): Pick<CutClient, 'ask' | 'point'> {
  return {
    ask: async (request) => {
      if (ms > 0) await new Promise((done) => setTimeout(done, ms));
      const bitmap = painted(request);
      return { kind: 'figure', figure: { width: bitmap.width, height: bitmap.height, bitmap, rgba: null } };
    },
    point: () => Promise.resolve({ kind: 'nothing' }),
  };
}
