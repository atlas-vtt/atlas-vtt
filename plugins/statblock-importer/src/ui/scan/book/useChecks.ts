import { useMemo } from 'react';
import { useExtractionState, useTeaches } from '../useExtraction';
import { useDraft } from './BookContext';
import { checks, type CheckItem } from './checkQueue';
import { templateFields } from './useTemplateFields';

/** What teaching asks now, on a book that is taught, and every question left to check (`checkQueue.ts`). */
export function useChecks(): { readonly asked: CheckItem | null; readonly items: readonly CheckItem[] } {
  const draft = useDraft();
  const teaches = useTeaches();
  const state = useExtractionState((each) => each.teach.state);
  const book = useExtractionState((each) => each.template);
  const kinds = useExtractionState((each) => each.kindTemplates);
  return useMemo(() => checks(draft, teaches ? state : null, (statblock) => templateFields(statblock, book, kinds).map((field) => field.key)), [draft, state, teaches, book, kinds]);
}
