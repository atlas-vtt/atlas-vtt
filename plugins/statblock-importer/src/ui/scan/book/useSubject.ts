import { askedCandidate } from '../../../teach/teachMachine';
import { usePageCount } from '../../panel/PanelContext';
import { shownPages } from '../../read/pageView';
import { useBookWork, useExtractionState } from '../useExtraction';
import { useDraft } from './BookContext';
import { statblocksInView } from './shownStatblock';
import { subjectOf, type Subject } from './subject';
import { useChecks } from './useChecks';
import type { ViewerState } from './viewerState';

/** What the screen is about now (`subjectOf`), as the book view and teaching hold it. */
export function useSubject(viewer: ViewerState): Subject | null {
  const { teacher } = useBookWork();
  const pageCount = usePageCount();
  const draft = useDraft();
  const state = useExtractionState((each) => each.teach.state);
  const { asked, items } = useChecks();
  const shownId = statblocksInView(draft.statblocks, viewer, pageCount).shown?.id ?? null;
  return subjectOf({ viewer, pages: shownPages(viewer, pageCount), shownId, box: teacher ? askedCandidate(state) : null, asked, items });
}
