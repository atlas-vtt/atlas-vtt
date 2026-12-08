import { turnedBox, type MapStretch } from '../../grid/mapStretch';
import type { TesseraView } from './levelOfDetail';

/**
 * A view of the world as a map's tessera layer sees it: in the image's own pixels, at the finer of the two
 * axes' detail, undoing the map's stretch (`MapStretch`). Of a turned image it is the upright box around the
 * view, which holds a little more. `image` is the image's size, null before one is shown.
 */
export function viewOnImage(view: TesseraView, stretch: MapStretch, image: { width: number; height: number } | null): TesseraView {
  const { x, y, rotation, offset } = stretch;
  const { x: shiftX = 0, y: shiftY = 0 } = offset ?? {};
  if (x === 1 && y === 1 && !rotation && !shiftX && !shiftY) return view;
  const { rect } = view;
  const unstretched = { x: (rect.x - shiftX) / x, y: (rect.y - shiftY) / y, width: rect.width / x, height: rect.height / y };
  const worldPerScreenPixel = view.worldPerScreenPixel / Math.max(x, y);
  if (!rotation || !image) return { rect: unstretched, worldPerScreenPixel };

  const { width, height } = image;
  const { cos, sin, corner } = turnedBox(width, height, stretch);
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [px, py] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
    // Back from the level box to the image as it lies: turned about its centre.
    const qx = unstretched.x + px * unstretched.width + corner.x - width / 2;
    const qy = unstretched.y + py * unstretched.height + corner.y - height / 2;
    xs.push(width / 2 + cos * qx - sin * qy);
    ys.push(height / 2 + sin * qx + cos * qy);
  }
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  return { rect: { x: left, y: top, width: Math.max(...xs) - left, height: Math.max(...ys) - top }, worldPerScreenPixel };
}
