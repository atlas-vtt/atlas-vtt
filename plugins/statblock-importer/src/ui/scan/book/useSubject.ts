import { useDraft } from './BookContext';
import { shownOf } from './shownStatblock';
import { subjectOf, type Subject } from './subject';
import { useChecks } from './useChecks';
import type { ViewerState } from './viewerState';

/** What the screen is about now (`subjectOf`). */
export function useSubject(viewer: ViewerState): Subject | null {
  const draft = useDraft();
  const { asked, items } = useChecks();
  return subjectOf({ viewer, shownId: shownOf(draft.statblocks, viewer)?.id ?? null, asked, items, own: draft.schema !== undefined });
}
