import { viewOf, type PageLayout } from '../../read/spreads';
import type { BookDraft, DraftStatblock } from './bookDraft';

/** A statblock to turn to, and show in the strip. */
export interface StatblockPlace {
  readonly page: number;
  readonly statblockId: string;
}

/** Where the reader is: the page in view, one page or two, and the statblock the strip was asked to show. */
export interface ReadingPlace {
  readonly page: number;
  readonly layout: PageLayout;
  readonly shown: string | null;
}

/**
 * The next statblock that `matches`, in the strip's order: the first after the one the strip shows (`shown` where it
 * is in view, else the first in view, as the strip falls back to it), else the first in a later view, going round to
 * the start; `null` where none matches.
 */
export function nextStatblock(draft: BookDraft, at: ReadingPlace, matches: (statblock: DraftStatblock) => boolean = () => true): StatblockPlace | null {
  // Stable, so statblocks of one page keep the draft's order, which is the strip's.
  const ordered = [...draft.statblocks].sort((a, b) => a.page - b.page);
  const view = viewOf(at.page, at.layout);
  const inView = (statblock: DraftStatblock): boolean => viewOf(statblock.page, at.layout) === view;
  const named = ordered.findIndex((statblock) => statblock.id === at.shown && inView(statblock));
  const current = named >= 0 ? named : ordered.findIndex(inView);
  const after = current >= 0 ? ordered.slice(current + 1) : ordered.filter((statblock) => viewOf(statblock.page, at.layout) > view);
  const next = after.find(matches) ?? ordered.find(matches);
  return next ? { page: next.page, statblockId: next.id } : null;
}
