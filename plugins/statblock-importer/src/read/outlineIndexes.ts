import type { OutlineEntry } from '../source/pdfTypes';

function under(entries: readonly OutlineEntry[], into: OutlineEntry[] = []): OutlineEntry[] {
  for (const entry of entries) {
    into.push(entry);
    under(entry.children, into);
  }
  return into;
}

const pagesOf = (entries: readonly OutlineEntry[]): number[] => under(entries).flatMap((entry) => (entry.page === null ? [] : [entry.page]));

/**
 * The page the sections reach: each one's own, and those of its entries up to where the next section begins (`then`
 * for the last of them: where the section after them begins, if it leads anywhere).
 */
function reachOf(sections: readonly OutlineEntry[], then: number | null): number {
  let reached = -Infinity;
  sections.forEach((section, at) => {
    const next = sections.slice(at + 1).find((later) => later.page !== null)?.page ?? then ?? Infinity;
    for (const page of [...(section.page === null ? [] : [section.page]), ...pagesOf(section.children).filter((each) => each <= next)]) reached = Math.max(reached, page);
  });
  return reached;
}

/**
 * The entries of the outline's lists that name earlier pages again: an index of a book's creatures, its adventures by
 * level. Such a list is a section at the outline's top level that leads nowhere itself, or back, and all of whose
 * entries lead to pages the sections ahead of it had reached already, one of them at least to an earlier page. It is a
 * way into the book and no place in it: a reader turning pages is in a chapter, never in the index that names it too.
 *
 * What a section reaches ends where the next one begins. An entry inside a chapter that leads far ahead (a class's
 * spells, kept in a later chapter) then takes nothing from the chapters after it.
 */
export function indexEntries(outline: readonly OutlineEntry[]): ReadonlySet<OutlineEntry> {
  const found = new Set<OutlineEntry>();
  const ahead: OutlineEntry[] = [];
  for (const section of outline) {
    const reached = reachOf(ahead, section.page);
    const pages = pagesOf(section.children);
    const again = pages.length > 0 && pages.every((page) => page <= reached) && pages.some((page) => page < reached) && (section.page === null || section.page < reached);
    if (again) for (const entry of under([section])) found.add(entry);
    else ahead.push(section);
  }
  return found;
}
