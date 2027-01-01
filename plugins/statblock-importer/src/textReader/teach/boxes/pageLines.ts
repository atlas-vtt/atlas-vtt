import type { BookLine } from '../../../detect/detectTypes';

const pages = new WeakMap<readonly BookLine[], ReadonlyMap<number, readonly BookLine[]>>();
const NONE: readonly BookLine[] = [];

/** The Book's lines on a page, in reading order. The pages are sorted out once for each Book: a step asks for them for every frame it makes. */
export function pageLines(lines: readonly BookLine[], page: number): readonly BookLine[] {
  let known = pages.get(lines);
  if (!known) {
    const made = new Map<number, BookLine[]>();
    for (const line of lines) {
      const own = made.get(line.page);
      if (own) own.push(line);
      else made.set(line.page, [line]);
    }
    known = made;
    pages.set(lines, known);
  }
  return known.get(page) ?? NONE;
}
