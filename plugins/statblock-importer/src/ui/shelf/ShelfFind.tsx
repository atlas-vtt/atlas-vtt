import React, { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { t } from '../../i18n';
import { MIN_SEARCH_CHARS, parseSearchQuery } from '../../read/searchQuery';
import type { Shelf } from '../../shelf/Shelf';
import { FindField } from '../read/find/FindField';
import { booksPart, joinParts, rowOfHit } from '../read/find/findList';
import { FindNote, shelfNotes, type Note } from '../read/find/FindNote';
import { FindResults } from '../read/find/FindResults';
import { NO_CURSOR, placeOfCursor, type FindCursor } from '../read/find/findWalk';
import { useShelfSearch } from '../read/find/useShelfSearch';

/**
 * The search of all books on its own, with no book open: the field, and under it the books that hold what is typed,
 * each with its best few results, in the rows and with the keys of a book's own search. Enter or a press opens the
 * book (on its own list of results, or at the result pressed) and ends the search (`onDone`).
 */
export function ShelfFind({ shelf, onDone }: { shelf: Shelf; onDone: () => void }): React.JSX.Element {
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState<FindCursor>(NO_CURSOR);
  const field = useRef<HTMLInputElement>(null);
  const listId = useId();
  const held = useSyncExternalStore(shelf.subscribe, shelf.getSnapshot);
  const found = useShelfSearch(shelf, query, true, null);
  const list = useMemo(() => joinParts([booksPart(found.books, false)]), [found.books]);
  const at = useMemo(() => placeOfCursor(list, cursor), [list, cursor]);
  const searched = parseSearchQuery(query).charCount >= MIN_SEARCH_CHARS;
  useEffect(() => field.current?.focus(), []);

  const go = (index: number): void => {
    const row = list.rows[rowOfHit(list, index) ?? -1];
    if (row?.kind !== 'hit') return;
    const { hit } = row;
    const sha256 = hit.kind === 'book' ? hit.sha256 : row.book;
    if (sha256 === undefined) return;
    shelf.open(sha256, { query, hit: hit.kind === 'heading' || hit.kind === 'text' || hit.kind === 'note' ? hit : null, alike: found.books.find((book) => book.sha256 === sha256)?.alike ?? [] });
    onDone();
  };
  const walk = (index: number): void => setCursor({ key: list.rows[rowOfHit(list, index) ?? -1]?.key ?? null, went: false, walked: true });
  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    const count = list.hits.length;
    const move = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : event.key === 'PageDown' ? 8 : event.key === 'PageUp' ? -8 : 0;
    if (move !== 0 && count > 0) walk(Math.abs(move) === 1 ? (at + move + count) % count : Math.min(count - 1, Math.max(0, at + move)));
    else if (event.key === 'Enter' && count > 0) go(at);
    else return;
    event.preventDefault();
  };

  const notes: Note[] = [];
  if (held.books.length === 0 && held.reading === 0) notes.push({ text: t('book.find.noBooks'), share: null });
  else if (searched && found.settled && found.books.length === 0 && found.reading === 0) notes.push({ text: t('book.find.nothing'), share: null });
  notes.push(...shelfNotes(found));
  return (
    <div className="asi-book-find asi-shelf-find" data-open>
      <FindField
        input={field}
        query={query}
        placeholder={t('book.find.everyBook')}
        listId={listId}
        expanded={list.hits.length > 0}
        activeId={`${listId}-${at}`}
        count={null}
        onQuery={(typed) => {
          setQuery(typed);
          setCursor(NO_CURSOR);
        }}
        onKeyDown={onKeyDown}
        onShow={() => undefined}
        onStep={() => undefined}
        onClose={onDone}
      />
      <div className="asi-shelf-find__results" data-stale={found.stale || undefined}>
        {list.rows.length > 0 && <FindResults id={listId} list={list} current={at} query={query} onActive={walk} onPick={go} />}
        {notes.map((note) => <FindNote key={note.text} note={note} />)}
      </div>
    </div>
  );
}
