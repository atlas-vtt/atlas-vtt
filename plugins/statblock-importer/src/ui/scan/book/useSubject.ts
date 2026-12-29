import { usePageCount } from '../../panel/PanelContext';
import { useDraft } from './BookContext';
import { statblocksInView } from './shownStatblock';
import { subjectOf, type Subject } from './subject';
import { useChecks } from './useChecks';
import type { ViewerState } from './viewerState';

/** What the screen is about now (`subjectOf`). */
export function useSubject(viewer: ViewerState): Subject | null {
  const pageCount = usePageCount();
  const draft = useDraft();
  const { asked, items } = useChecks();
  return subjectOf({ viewer, shownId: statblocksInView(draft.statblocks, viewer, pageCount).shown?.id ?? null, asked, items, own: draft.schema !== undefined });
}
