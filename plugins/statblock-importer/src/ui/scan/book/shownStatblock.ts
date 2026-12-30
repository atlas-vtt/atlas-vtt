import type { DraftStatblock } from '../../../scanJob/book/bookDraft';
import { useBookView, useDraft } from './BookContext';
import type { ViewerState } from './viewerState';

/** The statblock open in the strip, or the one a part is framed for; `null` while the strip lists them. */
export function shownOf(all: readonly DraftStatblock[], viewer: Pick<ViewerState, 'shown' | 'tool'>): DraftStatblock | null {
  const id = (viewer.tool.kind === 'box' ? viewer.tool.partOf : null) ?? viewer.shown;
  return id === null ? null : all.find((statblock) => statblock.id === id) ?? null;
}

export function useShownStatblock(): DraftStatblock | null {
  const { viewer } = useBookView();
  return shownOf(useDraft().statblocks, viewer);
}
