import { useMemo, useSyncExternalStore } from 'react';
import type { StoreApi } from 'zustand/vanilla';
import { notedHighlights, noteHits, noteWords, type NoteHit } from '../../../read/noteHits';
import type { Highlight, ReaderRecord } from '../../../read/readerTypes';
import { onPages, type PageScope } from './pageScope';

const NO_HIGHLIGHTS: readonly Highlight[] = [];
const noStore = (): (() => void) => () => undefined;

/**
 * The highlights of the book open whose note or name holds `query`, on `pages` where the search is held to them: read
 * from the book's record as it stands, so a note just typed is found, and folded again only as its highlights change.
 */
export function useBookNotes(record: StoreApi<ReaderRecord> | null, query: string, pages: PageScope): readonly NoteHit[] {
  const highlights = useSyncExternalStore(record ? record.subscribe : noStore, () => record?.getState().highlights ?? NO_HIGHLIGHTS);
  const noted = useMemo(() => notedHighlights(highlights), [highlights]);
  return useMemo(() => onPages(noteHits(noted, noteWords(query)), pages), [noted, query, pages]);
}
