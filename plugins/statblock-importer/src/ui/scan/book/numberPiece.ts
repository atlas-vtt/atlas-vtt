import { containsPoint, rectCentre, rectHeight, rectWidth, unionAll, type Rect } from '../../../geometry/rect';
import type { DraftStatblock } from '../../../scanJob/book/bookDraft';
import { boxesOf } from '../../../scanJob/book/ground';
import { regionOf } from '../../../scanJob/fieldRegions';

/** The piece of the page shown beside a token's number, and in it the print the number was read from. Pure. */
export interface NumberPiece {
  readonly page: number;
  readonly rect: Rect;
  readonly mark: Rect;
}

/** The first of the printed lines the field was read from, on whichever page. */
function printOf(statblock: DraftStatblock, key: string): { readonly page: number; readonly rect: Rect } | null {
  for (const page of [statblock.page, ...Object.keys(statblock.regionsBeyond ?? {}).map(Number)]) {
    const [first, ...rest] = regionOf(statblock, key, page) ?? [];
    if (!first) continue;
    const rect = unionAll([first, ...rest.filter((each) => each[1] < first[3] && each[3] > first[1])]) ?? first;
    // A line's box begins at the feet of the line above.
    return { page, rect: [rect[0], rect[1] + 1, rect[2], rect[3]] };
  }
  return null;
}

/**
 * A number out of a line is shown with what stands around it, `wide` times as long as it is high and no further than its
 * statblock goes: its sign, or the number it is one of two with, is what the user compares.
 */
export function numberPiece(statblock: DraftStatblock, key: string, wide: number): NumberPiece | null {
  const print = printOf(statblock, key);
  if (!print) return null;
  const { page, rect: mark } = print;
  const room = (wide * rectHeight(mark) - rectWidth(mark)) / 2;
  const [frame] = boxesOf(statblock).parts.filter((part) => part.page === page && containsPoint(part.rect, ...rectCentre(mark)));
  if (room <= 0 || !frame) return { page, rect: mark, mark };
  return { page, mark, rect: [Math.min(mark[0], Math.max(frame.rect[0], mark[0] - room)), mark[1], Math.max(mark[2], Math.min(frame.rect[2], mark[2] + room)), mark[3]] };
}
