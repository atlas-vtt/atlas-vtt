import { containsPoint, rectCentre, sameRect, type Rect } from '../../geometry/rect';
import type { BoxedStatblock, BoxPart } from '../../textReader/teach/boxes/boxTypes';
import type { DraftStatblock } from './bookDraft';

/**
 * Where a statblock stands: its frame on the book's pages, and the line its name stands on, which alone tells which
 * creature is printed there. A record about a statblock names it by its id (`sameStatblock`); a frame that has none, as
 * drawn on the page or read anew, is about the statblock whose own name line it starts with (`isOne`). Pure.
 */

/** Points a name's line is high where nothing has read it yet: the top of its frame stands for it. */
const LINE = 12;
/** On a page without words a box starts this far above the name of the statblock it frames: no other fits between, whose name and first lines take as much. */
const ROOM = 60;

/** A frame, and the line of the name in it where that is known: the first line of a box drawn, or what was read as the name. */
export interface Place extends BoxedStatblock {
  readonly name?: Rect;
}

type Framed = Pick<DraftStatblock, 'page' | 'rect' | 'continuation' | 'furtherParts'>;

/** A draft statblock's frame as the teaching names statblocks: its id, its box, the frame it runs on in, and its further parts. */
export function boxesOf(statblock: Framed & { readonly id?: string }): BoxedStatblock {
  const frame = statblock.continuation ? [{ page: statblock.page, rect: statblock.continuation }] : [];
  return { ...(statblock.id === undefined ? {} : { id: statblock.id }), parts: [{ page: statblock.page, rect: statblock.rect }, ...frame, ...(statblock.furtherParts ?? [])] };
}

export function placeOf(statblock: Framed & Pick<DraftStatblock, 'regions'>): Place {
  const name = statblock.regions?.name?.[0];
  return { parts: boxesOf(statblock).parts, ...(name ? { name } : {}) };
}

/** The frame `parts` name, as a draft statblock holds it: the first is its box, a second on that page the frame it runs on in, and the rest go on beyond them. */
export function framed({ parts }: BoxedStatblock): Framed | null {
  const [first, ...rest] = parts;
  if (!first) return null;
  const frame = rest[0]?.page === first.page ? rest[0] : null;
  const further = rest.filter((part) => part !== frame).map(({ page, rect }) => ({ page, rect }));
  return { page: first.page, rect: first.rect, ...(frame ? { continuation: frame.rect } : {}), ...(further.length > 0 ? { furtherParts: further } : {}) };
}

/** `a` and `b` name the same rectangles. */
export function sameParts(a: BoxedStatblock, b: BoxedStatblock): boolean {
  return a.parts.length === b.parts.length && a.parts.every(({ page, rect }, at) => b.parts[at]?.page === page && sameRect(b.parts[at].rect, rect));
}

/** Two records about one statblock: they name its id, or where one names none, the very same frame. */
export const sameStatblock = (a: BoxedStatblock, b: BoxedStatblock): boolean => (a.id !== undefined && b.id !== undefined ? a.id === b.id : sameParts(a, b));

/** The top line of a frame. */
const topLine = ([x0, y0, x1]: Rect): Rect => [x0, y0, x1, y0 + LINE];

/** The line the name in a frame stands on. */
export function nameLine({ parts: [first], name }: Place): BoxPart | null {
  return first ? { page: first.page, rect: name ?? topLine(first.rect) } : null;
}

/** The two are one line, or start one: a line over two columns is that of the left one. */
function sameLine(a: Rect, b: Rect): boolean {
  const across = (one: Rect, other: Rect): boolean => rectCentre(one)[1] > other[1] && rectCentre(one)[1] < other[3];
  return a[0] < rectCentre(b)[0] && b[0] < rectCentre(a)[0] && (across(a, b) || across(b, a));
}

/** The two frames are of one creature: they start with one line, which is the name's; where the user said that other words are the name, that line is as good. */
export function isOne(a: Place, b: Place): boolean {
  const lines = ({ parts: [first], name }: Place): Rect[] => (first ? [topLine(first.rect), ...(name ? [name] : [])] : []);
  return a.parts[0]?.page === b.parts[0]?.page && lines(a).some((one) => lines(b).some((other) => sameLine(one, other)));
}

/** The name of what stands at `place` is inside `frame`. */
export function startsIn(place: Place, { parts }: BoxedStatblock): boolean {
  const line = nameLine(place);
  return line !== null && parts.some((part) => part.page === line.page && containsPoint(part.rect, ...rectCentre(line.rect)));
}

/**
 * The statblock a frame drawn on the page is about: the one whose own name line is the first line in it. Where the page has
 * no words to tell that line by, it is the one that starts in the frame, right under its top. `null` for a statblock of its own.
 */
export function framedBy<T extends DraftStatblock>(statblocks: readonly T[], frame: Place): T | null {
  const top = frame.parts[0]?.rect[1] ?? 0;
  return statblocks.find((statblock) => {
    const place = placeOf(statblock);
    return frame.name ? isOne(place, frame) : startsIn(place, frame) && (nameLine(place)?.rect[1] ?? 0) < top + ROOM;
  }) ?? null;
}
