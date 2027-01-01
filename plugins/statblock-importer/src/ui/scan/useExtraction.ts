import { useSyncExternalStore } from 'react';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import { workOf, type BookWork } from '../../book/bookWork';
import type { Extraction } from '../../extract/Extraction';
import type { ExtractionState } from '../../extract/extractionState';
import { useBookSession } from '../panel/PanelContext';

/** Stands in for the store of an extraction the book does not have. */
const NO_EXTRACTION = createStore<ExtractionState | null>()(() => null);

/** The book's work, its extraction or its token making, where it has one. */
export function useOptionalBookWork(): BookWork | null {
  const session = useBookSession();
  return useSyncExternalStore(session.subscribe, () => workOf(session));
}

/** The book's work, for the parts of the book view that extraction and token making share. */
export function useBookWork(): BookWork {
  const work = useOptionalBookWork();
  if (!work) throw new Error('This part of the book needs its work.');
  return work;
}

/** The book's extraction where it has one; `null` until Extract mode needed it, and in a session that makes tokens. */
export function useOptionalExtraction(): Extraction | null {
  const session = useBookSession();
  return useSyncExternalStore(session.subscribe, () => session.extraction);
}

/** The book's extraction, for the parts of Extract mode that only an extraction has. */
export function useExtraction(): Extraction {
  const extraction = useOptionalExtraction();
  if (!extraction) throw new Error('This part of Extract needs the book\'s extraction.');
  return extraction;
}

/** A slice of the work's state; re-renders only when the slice changes. */
export function useExtractionState<T>(select: (state: ExtractionState) => T): T {
  return useStore(useBookWork().store, select);
}

/** A slice of the work's state for a part Read mode shows too: `absent` while the book has no work. */
export function useExtractionStateOr<T>(select: (state: ExtractionState) => T, absent: T): T {
  const work = useOptionalBookWork();
  return useStore(work?.store ?? NO_EXTRACTION, (state) => (state ? select(state) : absent));
}

/** The book is read by its own print: its statblocks name templates made of the book itself. */
export function useOwnPrint(): boolean {
  return useExtractionState((state) => state.draft?.schema !== undefined);
}

/** Whether a box drawn on the book teaches it (`Extraction.teaches`), followed as a scanned book's recognition ends. */
export function useTeaches(): boolean {
  const work = useBookWork();
  useStore(work.store, (state) => state.recognition.kind);
  return work.teaches;
}
