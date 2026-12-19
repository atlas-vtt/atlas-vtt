import React, { useEffect, useRef } from 'react';
import { BookOpen, Hash, Heading, ScrollText, TextSearch } from 'lucide-react';
import { t } from '../../i18n';
import type { BookSearchHit, IndexProgress, SearchPhase } from '../../read/searchModel';

function hitKey(hit: BookSearchHit, index: number): string {
  if (hit.kind === 'statblock') return `statblock:${hit.id}`;
  return `${hit.kind}:${hit.page}:${index}`;
}

function HitRow({ hit }: { hit: BookSearchHit }): React.JSX.Element {
  if (hit.kind === 'page') {
    return <><Hash aria-hidden /><span className="asi-book-find__label">{t('book.find.goToPage', { page: hit.page + 1 })}</span></>;
  }
  const page = <span className="asi-book-find__page">{t('book.find.page', { page: hit.page + 1 })}</span>;
  if (hit.kind === 'statblock') return <><ScrollText aria-hidden /><span className="asi-book-find__label">{hit.name}</span>{page}</>;
  if (hit.kind === 'contents') return <><BookOpen aria-hidden /><span className="asi-book-find__label">{hit.title}</span>{page}</>;
  if (hit.kind === 'heading') return <><Heading aria-hidden /><span className="asi-book-find__label">{hit.title}</span>{page}</>;
  return (
    <>
      <TextSearch aria-hidden />
      <span className="asi-book-find__label asi-book-find__snippet">
        {hit.parts.map((part, index) => (part.match ? <mark key={index}>{part.text}</mark> : <React.Fragment key={index}>{part.text}</React.Fragment>))}
      </span>
      {page}
    </>
  );
}

/** The muted line under the hits: indexing progress, search under way, or why text is not searched. */
function noteOf(status: SearchPhase, index: IndexProgress, shownCount: number, totalCount: number): string | null {
  if (status === 'indexing') return t('book.find.indexing', { percent: Math.round(index.share * 100) });
  if (status === 'searching') return t('book.find.searching');
  if (status === 'scanned') return t('book.find.scanned');
  if (status === 'restricted') return t('book.find.restricted');
  if (totalCount > shownCount) return t('book.find.more', { shown: shownCount, total: totalCount });
  return shownCount === 0 ? t('book.find.nothing') : null;
}

export interface FindListProps {
  readonly id: string;
  readonly hits: readonly BookSearchHit[];
  readonly totalCount: number;
  readonly status: SearchPhase;
  readonly index: IndexProgress;
  readonly active: number;
  readonly onActive: (index: number) => void;
  readonly onPick: (hit: BookSearchHit) => void;
}

/** The search's hits under its field, as Obsidian lists suggestions: the active one follows the arrow keys and the pointer. */
export function FindList({ id, hits, totalCount, status, index, active, onActive, onPick }: FindListProps): React.JSX.Element {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  const note = noteOf(status, index, hits.length, totalCount);
  return (
    <div className="asi-book-find__results">
      {hits.length > 0 && (
        <div ref={list} id={id} role="listbox" className="asi-book-find__list">
          {hits.map((hit, hitIndex) => (
            <div
              key={hitKey(hit, hitIndex)}
              id={`${id}-${hitIndex}`}
              role="option"
              aria-selected={hitIndex === active}
              className="asi-book-find__hit"
              data-kind={hit.kind}
              onPointerMove={() => hitIndex !== active && onActive(hitIndex)}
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
