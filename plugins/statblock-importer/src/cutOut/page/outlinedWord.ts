import type { Matrix, Path } from 'mupdf';
import { rectHeight, rectWidth, type Rect } from '../../geometry/rect';

/** In a word converted to a single path, the outer contours of the letters are neighbours
 * on a common baseline. Holes, accents and the flecks of a distressed face are much smaller. */
export function outlinedWord(path: Path, ctm: Matrix, rect: Rect): boolean {
  const height = rectHeight(rect);
  if (height < 3 || height > 42 || rectWidth(rect) < height * 2) return false;
  const letters: Rect[] = [];
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  const finish = (): void => {
    if (bottom - top > height * 0.6 && letters.length < 256) letters.push([left, top, right, bottom]);
    left = top = Infinity;
    right = bottom = -Infinity;
  };
  const point = (x: number, y: number): void => {
    const u = ctm[0] * x + ctm[2] * y + ctm[4];
    const v = ctm[1] * x + ctm[3] * y + ctm[5];
    left = Math.min(left, u);
    right = Math.max(right, u);
    top = Math.min(top, v);
    bottom = Math.max(bottom, v);
  };
  path.walk({
    moveTo(x, y) { finish(); point(x, y); },
    lineTo: point,
    curveTo(x1, y1, x2, y2, x3, y3) {
      point(x1, y1);
      point(x2, y2);
      point(x3, y3);
    },
  });
  finish();
  if (letters.length < 4) return false;
  letters.sort((a, b) => a[0] - b[0]);
  let end = rect[0];
  for (const letter of letters) {
    const gap = letter[0] - end;
    if (gap < -height * 0.15 || gap > height || rectWidth(letter) > height * 1.4 || rect[3] - letter[3] > height * 0.2) return false;
    end = letter[2];
  }
  return end > rect[2] - height / 2;
}
