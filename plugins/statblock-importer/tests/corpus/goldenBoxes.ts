import type { BookLine } from '../../src/detect/detectTypes';
import { normKey } from '../../src/detect/textNorm';
import { unionRect, type Rect } from '../../src/geometry/rect';
import type { BoxedStatblock, BoxPart } from '../../src/textReader/teach/boxes/boxTypes';
import type { GoldenStatblock } from './corpusBooks';
import { squash } from './teachUser';

/**
 * Where each statblock of a truth stands, as a user boxes it: one box per page and column it is set
 * in. A truth holds only the page and the name's box, so the rest is found in the line stream
 * without detection (a learner that leans on detection gets no help from it): from the name's line
 * up to the next statblock's name, on the statblock's own pages, the lines that print a value of
 * the truth (a short value whole, a long one by its first and last letters). Each part is the box
 * around its lines with the room `recordPlace` gives them.
 */

export interface GoldenBox {
  readonly golden: GoldenStatblock;
  readonly statblock: BoxedStatblock;
  /** Where its name stands in the line stream: book order. */
  readonly at: number;
  /** No line touches the name's box or prints the name: the box is the name's alone. */
  readonly unnamed: boolean;
}

const ROOM = 2;
/** Points a line may stand off the name's box and still be its line. */
const TOUCH = 2;
/** A value shorter than this, squashed, prints in too many places to place a statblock by. */
const PROBE_MIN = 5;
/** A long value is looked for by this many letters at each end, so a line break inside it does not hide it. */
const PROBE_END = 12;

function grown([x0, y0, x1, y1]: Rect): Rect {
  return [x0 - ROOM, y0 - ROOM, x1 + ROOM, y1 + ROOM];
}

function touches(a: Rect, b: readonly number[]): boolean {
  return Math.min(a[2], b[2] ?? 0) - Math.max(a[0], b[0] ?? 0) > -TOUCH && Math.min(a[3], b[3] ?? 0) - Math.max(a[1], b[1] ?? 0) > -TOUCH;
}

function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === 'object') return Object.values(value).flatMap(strings);
  return [];
}

function probesOf(golden: GoldenStatblock): string[] {
  const printed = [...Object.entries(golden.fields).flatMap(([key, value]) => (key === 'image' ? [] : strings(value))), ...strings(golden.unmapped)];
  return printed.flatMap((text) => {
    const squashed = squash(text);
    if (squashed.length < PROBE_MIN) return [];
    return squashed.length <= 2 * PROBE_END ? [squashed] : [squashed.slice(0, PROBE_END), squashed.slice(-PROBE_END)];
  });
}

/** The narrower of two lines or parts overlaps the other by at least this share of its width: they stand in one column. */
const SAME_COLUMN = 0.5;

function sameColumn(a: Rect, b: Rect): boolean {
  const shared = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  return shared >= SAME_COLUMN * Math.min(a[2] - a[0], b[2] - b[0]);
}

function joined(parts: readonly BoxPart[]): BoxPart[] {
  const out: { page: number; rect: Rect }[] = [];
  for (const part of parts) {
    const into = out.find((each) => each.page === part.page && sameColumn(each.rect, part.rect));
    if (into) into.rect = unionRect(into.rect, part.rect);
    else out.push({ ...part });
  }
  return out.length === parts.length ? out : joined(out);
}

/** Lines boxed as a user boxes them: one part per page and column, a line joining the part of the lines it stands under. */
export function goldenParts(lines: readonly BookLine[]): BoxPart[] {
  return joined(lines.map((line) => ({ page: line.page, rect: line.bbox }))).map((part) => ({ page: part.page, rect: grown(part.rect) }));
}

function nameLines(byPage: ReadonlyMap<number, readonly BookLine[]>, golden: GoldenStatblock): BookLine[] {
  const onPage = byPage.get(golden.page) ?? [];
  const box = golden.nameBbox;
  const touching = box ? onPage.filter((line) => touches(line.bbox, box)) : [];
  return touching.length ? touching : onPage.filter((line) => normKey(line.text) === normKey(golden.name));
}

function valueLines(window: readonly BookLine[], probes: readonly string[]): BookLine[] {
  const ends: number[] = [];
  let text = '';
  for (const line of window) {
    text += squash(line.text);
    ends.push(text.length);
  }
  const hit = new Set<number>();
  for (const probe of probes) {
    const from = text.indexOf(probe);
    if (from < 0) continue;
    window.forEach((_, at) => {
      const start = at ? ends[at - 1] ?? 0 : 0;
      if (start < from + probe.length && (ends[at] ?? 0) > from) hit.add(at);
    });
  }
  return window.filter((_, at) => hit.has(at));
}

export function goldenBoxes(lines: readonly BookLine[], goldens: readonly GoldenStatblock[]): GoldenBox[] {
  const byPage = new Map<number, BookLine[]>();
  for (const line of lines) {
    const page = byPage.get(line.page);
    if (page) page.push(line);
    else byPage.set(line.page, [line]);
  }
  const names = goldens.map((golden) => nameLines(byPage, golden));
  const starts = [...new Set(names.flatMap((own) => (own.length ? [Math.min(...own.map((line) => line.index))] : [])))].sort((a, b) => a - b);
  return goldens.map((golden, at) => {
    const own = names[at] ?? [];
    if (!own.length) return { golden, at: Number.MAX_SAFE_INTEGER, statblock: { parts: [{ page: golden.page, rect: grown(golden.nameBbox ?? [0, 0, 0, 0]) }] }, unnamed: true };
    const start = Math.min(...own.map((line) => line.index));
    const end = starts.find((index) => index > start) ?? lines.length;
    const pages = new Set(golden.pages.length ? golden.pages : [golden.page]);
    const window = lines.slice(start, end).filter((line) => pages.has(line.page));
    const kept = new Set([...own, ...valueLines(window, probesOf(golden))].map((line) => line.index));
    return { golden, at: start, statblock: { parts: goldenParts(lines.filter((line) => kept.has(line.index))) }, unnamed: false };
  });
}
