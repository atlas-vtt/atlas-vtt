import { useMemo, useSyncExternalStore } from 'react';
import type { StoreApi } from 'zustand/vanilla';
import { notedHighlights, noteHits, noteWords, type NoteHit } from '../../../read/noteHits';
import type { Highlight, ReaderRecord } from '../../../read/readerTypes';

const NO_HIGHLIGHTS: readonly Highlight[] = [];
const noStore = (): (() => void) => () => undefined;

/**
 * The highlights of the book open whose note or name holds `query`: read from the book's record as it stands, so a
 * note just typed is found, and folded again only as its highlights change.
 */
export function useBookNotes(record: StoreApi<ReaderRecord> | null, query: string): readonly NoteHit[] {
  const highlights = useSyncExternalStore(record ? record.subscribe : noStore, () => record?.getState().highlights ?? NO_HIGHLIGHTS);
  const noted = useMemo(() => notedHighlights(highlights), [highlights]);
  return useMemo(() => noteHits(noted, noteWords(query)), [noted, query]);
}
