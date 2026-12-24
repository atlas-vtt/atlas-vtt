import React from 'react';
import { t } from '../../../i18n';
import type { BookSearchResult } from '../../../read/searchModel';
import type { ShelfSearch } from './useShelfSearch';

export interface Note {
  readonly text: string;
  /** How far the book is read for the search, from 0 to 1; `null` where that is not what the line says. */
  readonly share: number | null;
}

/**
 * The one quiet line under the results: how far a book still being read is, why a book's text is not searched, or
 * that nothing was found. None while a search of a read book is under way: it is through before a line could be read;
 * `waiting` says other books are still to answer, so nothing is said to be found nowhere yet.
 */
export function noteOf(result: Pick<BookSearchResult, 'status' | 'index'>, found: number, waiting = false): Note | null {
  if (result.status === 'indexing') return { text: t('book.find.indexing', { percent: Math.round(result.index.share * 100) }), share: result.index.share };
  if (result.status === 'scanned') return { text: t('book.find.scanned'), share: null };
  if (result.status === 'restricted') return { text: t('book.find.restricted'), share: null };
  return result.status === 'done' && found === 0 && !waiting ? { text: t('book.find.nothing'), share: null } : null;
}

/**
 * What the search of all books says at the list's foot: how many books are still being read, as a count that stands
 * still between books, and, once, how many it found scanned with no text.
 */
export function shelfNotes(others: Pick<ShelfSearch, 'reading' | 'scanned'>): Note[] {
  const notes: Note[] = [];
  if (others.reading > 0) notes.push({ text: t('book.find.reading', { count: others.reading }), share: null });
  if (others.scanned > 0) notes.push({ text: t('book.find.scannedBooks', { count: others.scanned }), share: null });
  return notes;
}

export function FindNote({ note }: { note: Note }): React.JSX.Element {
  return (
    <p className="asi-book-find__note" role="status">
      {note.share !== null && <span className="asi-book-find__progress" aria-hidden="true"><span style={{ transform: `scaleX(${note.share})` }} /></span>}
      {note.text}
    </p>
  );
}
