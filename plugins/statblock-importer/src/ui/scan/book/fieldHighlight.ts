import type { Rect } from '../../../geometry/rect';
import type { DraftStatblock } from '../../../scanJob/book/bookDraft';
import { regionOf } from '../../../scanJob/fieldRegions';
import { useBookView } from './BookContext';
import { useStatblocksInView } from './shownStatblock';
import type { ViewerState } from './viewerState';

const NONE: readonly Rect[] = [];

/**
 * Where on `page` the value under the pointer in the strip (or the one pointed at) was read: the strip's statblock's own
 * record of it, never a guess; nothing where the reading kept none, or on any other page.
 */
export function highlightOn(viewer: Pick<ViewerState, 'mode' | 'field' | 'tool'>, shown: Pick<DraftStatblock, 'id' | 'page' | 'regions'> | null, page: number): readonly Rect[] {
  // The value pointed at stays lit while the pointer is elsewhere.
  const { tool } = viewer;
  const field = tool.kind === 'point' ? { statblockId: tool.statblockId, key: tool.key } : viewer.field;
  if (viewer.mode !== 'statblocks' || !field || !shown || shown.id !== field.statblockId || shown.page !== page) return NONE;
  return regionOf(shown, field.key) ?? NONE;
}

/** `highlightOn` for the book view as it is now. */
export function useFieldHighlight(page: number): readonly Rect[] {
  const { viewer } = useBookView();
  return highlightOn(viewer, useStatblocksInView().shown, page);
}
