import { containsPoint, overlapArea, rectHeight, rectWidth, type Rect } from '../../geometry/rect';

/**
 * What a page's lines of type say of a figure: nothing where they are a caption or a label, which may lie over it; but
 * where they stand in a block, there is no figure.
 */

/** Lines that make a block, one under the other. */
const BLOCK = 3;
/** The room between two lines of a block, by the height of the higher. */
const APART = 1.2;

/** The lines that stand in blocks, each block's in a list of its own, and each as high as to touch the next. */
export function printBlocks(lines: readonly Rect[]): Rect[][] {
  const sorted = [...lines].sort((a, b) => a[1] - b[1]);
  const blocks: { readonly rects: Rect[]; rows: number }[] = [];
  for (const line of sorted) {
    const above = blocks.find(({ rects }) => rects.some((each) => follows(each, line)));
    if (!above) {
      blocks.push({ rects: [line], rows: 1 });
      continue;
    }
    // Pieces of one line count once.
    if (above.rects.every((each) => line[1] > (each[1] + each[3]) / 2)) above.rows++;
    above.rects.push(line);
  }
  return blocks.filter(({ rows }) => rows >= BLOCK).map(({ rects }) => rects.map(([x0, y0, x1, y1]) => [x0, y0 - ((y1 - y0) * APART) / 2, x1, y1 + ((y1 - y0) * APART) / 2]));
}

function follows(above: Rect, line: Rect): boolean {
  const height = Math.max(rectHeight(above), rectHeight(line));
  return line[1] - above[3] <= height * APART && Math.min(above[2], line[2]) > Math.max(above[0], line[0]);
}

/** Whether a place lies in a block of print. */
export const onPrint = (blocks: readonly (readonly Rect[])[], x: number, y: number): boolean => blocks.some((block) => block.some((line) => containsPoint(line, x, y)));

/** Parts of the square's side looked at. */
const PARTS = 48;
/** How much more a part on print takes from the square's subject than one beside it gives. */
const AGAINST = 2;

/**
 * The square moved off the print: where it takes in a column beside the picture, the picture is meant, and as much of it
 * as the square is large. Between two columns it is what lies between them.
 */
export function besidePrint(framed: Rect, blocks: readonly (readonly Rect[])[], image: { readonly width: number; readonly height: number }): Rect {
  const [x0, y0, x1, y1] = clearOfPrint(framed, blocks);
  const [left, right] = moved([framed[0], framed[2]], [x0, x1], image.width);
  const [top, bottom] = moved([framed[1], framed[3]], [y0, y1], image.height);
  return [left, top, right, bottom];
}

type Stretch = readonly [from: number, to: number];

/** `whole` pushed along until it starts, or ends, where `clear` does. */
function moved([from, to]: Stretch, clear: Stretch, end: number): Stretch {
  const [cutBefore, cutAfter] = [clear[0] > from, clear[1] < to];
  if (cutBefore === cutAfter) return clear;
  return cutBefore ? [clear[0], Math.max(clear[1], Math.min(end, clear[0] + to - from))] : [Math.min(clear[0], Math.max(0, clear[1] - (to - from))), clear[1]];
}

/** The part of the square that holds the most picture and the least print. */
function clearOfPrint(framed: Rect, blocks: readonly (readonly Rect[])[]): Rect {
  const near = blocks.filter((block) => block.some((line) => overlapArea(line, framed) > 0));
  if (near.length === 0) return framed;
  const [across, down] = [rectWidth(framed) / PARTS, rectHeight(framed) / PARTS];
  const worth = Array.from({ length: PARTS }, (_, row) => Array.from({ length: PARTS }, (_part, column) => (
    onPrint(near, framed[0] + (column + 0.5) * across, framed[1] + (row + 0.5) * down) ? -AGAINST : 1
  )));
  let best = { sum: 0, x0: 0, y0: 0, x1: PARTS, y1: PARTS };
  for (let y0 = 0; y0 < PARTS; y0++) {
    const columns = new Array<number>(PARTS).fill(0);
    for (let y1 = y0; y1 < PARTS; y1++) {
      let sum = 0;
      let x0 = 0;
      for (let x = 0; x < PARTS; x++) {
        columns[x] = (columns[x] ?? 0) + (worth[y1]?.[x] ?? 0);
        if (sum <= 0) {
          sum = 0;
          x0 = x;
        }
        sum += columns[x] ?? 0;
        if (sum > best.sum) best = { sum, x0, y0, x1: x + 1, y1: y1 + 1 };
      }
    }
  }
  return [framed[0] + best.x0 * across, framed[1] + best.y0 * down, framed[0] + best.x1 * across, framed[1] + best.y1 * down];
}
