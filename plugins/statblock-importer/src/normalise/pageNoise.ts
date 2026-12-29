import type { Rect } from '../geometry/rect';
import type { RepeatingLine } from '../pipeline/analysisTypes';

/**
 * Noise: text the reader never sees as part of a statblock. Off the page (pasteboard copies that
 * a book keeps outside its CropBox), drawn invisibly, or a line that repeats on at least 30 %
 * of the pages within 2 % of the same place (same height, and the same left edge, right edge or
 * centre, since a footer grows from its aligned edge): running heads, folios, buyer watermarks.
 * Anywhere on the page a line repeats when its text does exactly (a watermark), unless it is one of a stack of lines
 * that says other things from page to page (`keptInFlow`: a card's "Treasure: None"). A line standing
 * apart in the outer bands of the page (no other text within its own height on the side towards
 * the middle of the page; a watermark under a footer does not count) also repeats when its text does apart from digits ("p. 34" and "p. 35") or when its style does
 * (a footer that names the chapter: its words change, never its style or place).
 * Elsewhere digits count, so a statblock's "Armor 12" at the top of many one-creature pages is
 * never noise; a line in the flow of text (a "Names:" line closing a creature at the foot of
 * its page) never repeats by shape or style; and the book's three most used styles never count by
 * style alone, since body text on a baseline grid ends at the same place on many pages.
 */

export const REPEAT_SHARE = 0.3;
export const REPEAT_TOLERANCE = 0.02;
export const MIN_REPEAT_PAGES = 3;
/** Share of the page height at the top and at the bottom where a repeating style is a running line. */
export const MARGIN_BAND = 0.08;

/** The centre of the box lies outside the page. */
export function isOffPage(bbox: Rect, width: number, height: number): boolean {
  const x = (bbox[0] + bbox[2]) / 2;
  const y = (bbox[1] + bbox[3]) / 2;
  return x < 0 || y < 0 || x > width || y > height;
}

/** A line's text as compared across pages: lower case, spaces collapsed. */
export function lineKey(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

/** A line's text with its digits left out: how folios match. */
export function lineShape(text: string): string {
  return lineKey(text).replace(/\p{Nd}+/gu, '#');
}

/** Where a line sits, as shares of the page's width and height: left edge, right edge, middle height. */
export interface Place {
  readonly x0: number;
  readonly x1: number;
  readonly y: number;
}

/** A line's key, the style of its first span, its place, and whether it stands apart from other text. */
export interface LinePlace extends Place {
  readonly key: string;
  readonly style: string;
  readonly apart: boolean;
}

/**
 * A line stands apart when no other line it overlaps sideways lies within this many of its heights
 * on the side towards the middle of the page.
 */
export const APART_HEIGHTS = 1;

interface PlacedLine {
  readonly bbox: readonly [number, number, number, number];
}

/** For each line, whether it stands apart from the text towards the page's middle (running heads, folios). */
export function linesApart(lines: readonly PlacedLine[], pageHeight: number): boolean[] {
  return lines.map((line, index) => {
    const reach = APART_HEIGHTS * Math.max(1, line.bbox[3] - line.bbox[1]);
    const upper = line.bbox[1] + line.bbox[3] < pageHeight;
    return !lines.some((other, at) => at !== index && other.bbox[0] < line.bbox[2] && other.bbox[2] > line.bbox[0]
      && (upper ? other.bbox[1] >= line.bbox[1] && other.bbox[1] < line.bbox[3] + reach : other.bbox[3] <= line.bbox[3] && other.bbox[3] > line.bbox[1] - reach));
  });
}

interface Placed extends Place {
  readonly page: number;
}

function near(a: Place, b: Place): boolean {
  if (Math.abs(a.y - b.y) > REPEAT_TOLERANCE) return false;
  return Math.abs(a.x0 - b.x0) <= REPEAT_TOLERANCE || Math.abs(a.x1 - b.x1) <= REPEAT_TOLERANCE
    || Math.abs((a.x0 + a.x1) / 2 - (b.x0 + b.x1) / 2) <= REPEAT_TOLERANCE;
}

/** In the outer bands of the page and apart from the flow of text. */
function runningPlace(place: LinePlace): boolean {
  return place.apart && (place.y < MARGIN_BAND || place.y > 1 - MARGIN_BAND);
}

/** Places of one group where the group sits on at least `needed` pages. */
function recurringPlaces(places: readonly Placed[], needed: number): Placed[] {
  if (new Set(places.map((place) => place.page)).size < needed) return [];
  const used = new Set<number>();
  const found: Placed[] = [];
  places.forEach((seed, index) => {
    if (used.has(index)) return;
    const members = places.flatMap((place, at) => (near(place, seed) ? [at] : []));
    if (new Set(members.map((at) => places[at]?.page)).size < needed) return;
    for (const at of members) used.add(at);
    found.push(seed);
  });
  return found;
}

function grouped(pages: readonly (readonly LinePlace[])[], keyOf: (place: LinePlace) => string | null): Map<string, Placed[]> {
  const groups = new Map<string, Placed[]>();
  pages.forEach((places, page) => {
    for (const place of places) {
      const key = keyOf(place);
      if (!key) continue;
      const placed = { page, x0: place.x0, x1: place.x1, y: place.y };
      const list = groups.get(key);
      if (list) list.push(placed);
      else groups.set(key, [placed]);
    }
  });
  return groups;
}

/** Lines that repeat at one place on enough pages; `pages[i]` lists the places on page `i`. */
export function findRepeating(pages: readonly (readonly LinePlace[])[], bodyStyles: ReadonlySet<string>): RepeatingLine[] {
  const needed = Math.max(MIN_REPEAT_PAGES, Math.ceil(REPEAT_SHARE * pages.length));
  if (pages.length < needed) return [];
  const repeating: RepeatingLine[] = [];
  const collect = (kind: RepeatingLine['kind'], valueOf: (place: LinePlace) => string | null): void => {
    for (const [value, places] of grouped(pages, valueOf)) {
      for (const { x0, x1, y } of recurringPlaces(places, needed)) repeating.push({ kind, value, x0, x1, y });
    }
  };
  collect('text', (place) => place.key || null);
  collect('shape', (place) => (runningPlace(place) && place.key ? lineShape(place.key) : null));
  collect('style', (place) => (runningPlace(place) && !bodyStyles.has(place.style) ? place.style : null));
  return repeating;
}

function matches(line: RepeatingLine, place: LinePlace): boolean {
  switch (line.kind) {
    case 'text': return line.value === place.key;
    case 'shape': return runningPlace(place) && line.value === lineShape(place.key);
    case 'style': return runningPlace(place) && line.value === place.style;
  }
}

export function isRepeating(place: LinePlace, repeating: readonly RepeatingLine[]): boolean {
  return repeating.some((line) => near(line, place) && matches(line, place));
}

/** Lines of one text begin at one edge, a line of words also a little further in, or share their middle: in shares of their height. */
const SAME = 0.1;
const INDENT = 0.6;
/** Wider than high: neither a sign alone nor print turned on its side. */
const isLine = ({ bbox: [x0, y0, x1, y1] }: PlacedLine): boolean => x1 - x0 > y1 - y0;

/** Right over or under each other, in one text. */
function stacked(a: PlacedLine, b: PlacedLine): boolean {
  const height = Math.max(1, Math.min(a.bbox[3] - a.bbox[1], b.bbox[3] - b.bbox[1]));
  const apart = Math.abs(a.bbox[1] + a.bbox[3] - b.bbox[1] - b.bbox[3]) / 2;
  const further = Math.abs(a.bbox[0] - b.bbox[0]);
  const aligned = further <= SAME * height || (isLine(a) && isLine(b) && (further <= INDENT * height || Math.abs(a.bbox[0] + a.bbox[2] - b.bbox[0] - b.bbox[2]) / 2 <= SAME * height));
  return aligned && apart > 0.5 * height && Math.max(a.bbox[1] - b.bbox[3], b.bbox[1] - a.bbox[3]) <= height;
}

/**
 * Which repeating lines are text all the same: those away from the outer bands in a stack with a line that does not
 * repeat. A stack that repeats as a whole (a menu of the chapters on every page) is none.
 */
export function keptInFlow(lines: readonly PlacedLine[], repeating: readonly boolean[], pageHeight: number): boolean[] {
  const inner = lines.map(({ bbox }) => (bbox[1] + bbox[3]) / 2 > MARGIN_BAND * pageHeight && (bbox[1] + bbox[3]) / 2 < (1 - MARGIN_BAND) * pageHeight);
  const kept = lines.map(() => false);
  const reached = lines.flatMap((_, at) => (repeating[at] ? [] : [at]));
  for (const from of reached) lines.forEach((line, at) => {
    const own = lines[from];
    if (!repeating[at] || kept[at] || !inner[at] || !own || !stacked(line, own)) return;
    kept[at] = true;
    reached.push(at);
  });
  return kept;
}
