import { viewOf, type Paging } from '../../read/spreads';
import type { BookDraft, DraftStatblock } from './bookDraft';

/** A statblock to turn to, and show in the strip. */
export interface StatblockPlace {
  readonly page: number;
  readonly statblockId: string;
}

/** Where the reader is: the page in view, one page or two, and the statblock open in the strip. */
export interface ReadingPlace extends Paging {
  readonly page: number;
  readonly shown: string | null;
}

/**
 * The next statblock that `matches`, in the order of the book: the first after the one open in the strip, where that is
 * in view, else the first from the pages in view on, going round to the start; `null` where none matches.
 */
export function nextStatblock(draft: BookDraft, at: ReadingPlace, matches: (statblock: DraftStatblock) => boolean = () => true): StatblockPlace | null {
  // Stable, so statblocks of one page keep the draft's order.
  const ordered = [...draft.statblocks].sort((a, b) => a.page - b.page);
  const view = viewOf(at.page, at);
  const open = ordered.findIndex((statblock) => statblock.id === at.shown && viewOf(statblock.page, at) === view);
  const after = open >= 0 ? ordered.slice(open + 1) : ordered.filter((statblock) => viewOf(statblock.page, at) >= view);
  const next = after.find(matches) ?? ordered.find(matches);
  return next ? { page: next.page, statblockId: next.id } : null;
}
