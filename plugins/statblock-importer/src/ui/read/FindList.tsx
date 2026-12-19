import React, { useEffect, useRef } from 'react';
import { Hash, ScrollText, TextSearch } from 'lucide-react';
import { t } from '../../i18n';
import type { SearchHit } from '../../read/bookSearch';
import { MAX_TEXT_HITS } from '../../read/pageTexts';
import type { TextStatus } from './useBookSearch';

function hitKey(hit: SearchHit, index: number): string {
  return hit.kind === 'statblock' ? `statblock:${hit.id}` : `${hit.kind}:${hit.page}:${index}`;
}

function HitRow({ hit }: { hit: SearchHit }): React.JSX.Element {
  if (hit.kind === 'page') {
    return <><Hash aria-hidden /><span className="asi-book-find__label">{t('book.find.goToPage', { page: hit.page + 1 })}</span></>;
  }
  const page = <span className="asi-book-find__page">{t('book.find.page', { page: hit.page + 1 })}</span>;
  if (hit.kind === 'statblock') return <><ScrollText aria-hidden /><span className="asi-book-find__label">{hit.name}</span>{page}</>;
  return (
    <>
      <TextSearch aria-hidden />
      <span className="asi-book-find__label asi-book-find__snippet">{hit.snippet.before}<mark>{hit.snippet.match}</mark>{hit.snippet.after}</span>
      {page}
    </>
  );
}

/** The muted line under the hits: the search under way, its end, or why the text is not searched. */
function noteOf(status: TextStatus, count: number): string | null {
  if (status === 'searching') return t('book.find.searching');
  if (status === 'scanned') return t('book.find.scanned');
  if (status === 'capped') return t('book.find.capped', { count: MAX_TEXT_HITS });
  return count === 0 ? t('book.find.nothing') : null;
}

export interface FindListProps {
  readonly id: string;
  readonly hits: readonly SearchHit[];
  readonly text: TextStatus;
  readonly active: number;
  readonly onActive: (index: number) => void;
  readonly onPick: (hit: SearchHit) => void;
}

/** The search's hits under its field, as Obsidian lists suggestions: the active one follows the arrow keys and the pointer. */
export function FindList({ id, hits, text, active, onActive, onPick }: FindListProps): React.JSX.Element {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  const note = noteOf(text, hits.length);
  return (
    <div className="asi-book-find__results">
      {hits.length > 0 && (
        <div ref={list} id={id} role="listbox" className="asi-book-find__list">
          {hits.map((hit, index) => (
            <div
              key={hitKey(hit, index)}
              id={`${id}-${index}`}
              role="option"
              aria-selected={index === active}
              className="asi-book-find__hit"
              data-kind={hit.kind}
              onPointerMove={() => index !== active && onActive(index)}
              // The field keeps the focus, so the keys go on working in it.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onPick(hit)}
            >
              <HitRow hit={hit} />
            </div>
          ))}
        </div>
      )}
      {note && <p className="asi-book-find__note">{note}</p>}
    </div>
  );
}
