import React, { useMemo } from 'react';
import { t } from '../../../i18n';
import type { PageNumbers } from '../../../read/pageNumbers';
import { noteLine, type NoteHit } from '../../../read/noteHits';
import type { SnippetPart } from '../../../read/searchModel';
import { usePageNumbers } from '../PageNumbersContext';
import { cutLine, type FindHit, type FindRow, type FindSection } from './findList';
import { pageLong, pageShort } from './pageNames';

/** The rows of the search's list: a section's name, a page's head over its lines, and the results themselves. */

const SECTION_LABELS: Record<FindSection, 'book.find.statblocks' | 'book.find.titles' | 'book.find.notes' | 'book.find.text' | 'book.find.similar' | 'book.find.books'> = {
  statblocks: 'book.find.statblocks',
  titles: 'book.find.titles',
  notes: 'book.find.notes',
  text: 'book.find.text',
  similar: 'book.find.similar',
  books: 'book.find.books',
};

/** A line of the text: what leads up to the match kept short and cut at its start, the match and what follows cut at the row's end. */
export function TextLine({ parts, lead }: { parts: readonly SnippetPart[]; lead: number }): React.JSX.Element {
  const cut = cutLine(parts, lead);
  return (
    <span className="asi-book-find__line">
      {cut.lead !== '' && <span className="asi-book-find__lead"><span>{cut.lead}</span></span>}
      <span className="asi-book-find__rest">
        {cut.rest.map((part, index) => (part.match ? <mark key={index}>{part.text}</mark> : <React.Fragment key={index}>{part.text}</React.Fragment>))}
      </span>
    </span>
  );
}

/** A note hit: the words found in the note (or the highlight's name), and under them, quiet, what the highlight is listed by. */
export function NoteLines({ hit, lead }: { hit: NoteHit; lead: number }): React.JSX.Element {
  const parts = useMemo(() => noteLine(hit), [hit]);
  return (
    <span className="asi-book-find__noted">
      <TextLine parts={parts} lead={lead} />
      <span className="asi-book-find__passage">{hit.passage}</span>
    </span>
  );
}

/** A result's own content; `paged` says its page beside a line of text, which stands under no page's head. */
function HitContent({ hit, lead, paged, numbers }: { hit: FindHit; lead: number; paged: boolean; numbers: PageNumbers | undefined }): React.JSX.Element {
  if (hit.kind === 'book') {
    return (
      <>
        <span className="asi-book-find__label">{hit.title}</span>
        <span className="asi-book-find__tally">{t('book.find.tally', { count: hit.count })}</span>
      </>
    );
  }
  const page = <span className="asi-book-find__page">{pageShort(hit.page, numbers)}</span>;
  if (hit.kind === 'text') return <><TextLine parts={hit.parts} lead={lead} />{paged && page}</>;
  if (hit.kind === 'note') return <><NoteLines hit={hit} lead={lead} />{page}</>;
  if (hit.kind === 'page') return <span className="asi-book-find__label">{t('book.find.goToPage', { page: numbers ? numbers.label(hit.page) : hit.page + 1 })}</span>;
  return <><span className="asi-book-find__label">{hit.kind === 'statblock' ? hit.name : hit.title}</span>{page}</>;
}

export interface FindRowProps {
  readonly row: FindRow;
  /** The list's id, which names each result's element for the field. */
  readonly listId: string;
  readonly top: number;
  /** A result's place among all results; `-1` for a head. */
  readonly at: number;
  readonly current: boolean;
  readonly total: number;
  /** Characters of a text line that may stand before its match. */
  readonly lead: number;
  readonly measure: (element: HTMLElement | null) => void;
  readonly index: number;
  readonly onPick: (at: number) => void;
}

export const FindRowView = React.memo(function FindRowView({ row, listId, top, at, current, total, lead, measure, index, onPick }: FindRowProps): React.JSX.Element {
  const style = { transform: `translateY(${top}px)` };
  const numbers = usePageNumbers();
  if (row.kind === 'section') {
    return (
      <div ref={measure} data-index={index} className="asi-book-find__row asi-book-find__section" data-key={row.key} style={style} role="presentation">
        <span>{t(SECTION_LABELS[row.section])}</span>
        <span className="asi-book-find__tally">{t('book.find.tally', { count: row.count })}</span>
      </div>
    );
  }
  if (row.kind === 'page') {
    return (
      <div ref={measure} data-index={index} className="asi-book-find__row asi-book-find__group" data-key={row.key} style={style} role="presentation">
        <span>{pageLong(row.page, numbers)}</span>
        <span className="asi-book-find__tally">{t('book.find.tally', { count: row.count })}</span>
      </div>
    );
  }
  return (
    <div
      ref={measure}
      data-index={index}
      id={`${listId}-${at}`}
      role="option"
      aria-selected={current}
      aria-posinset={at + 1}
      aria-setsize={total}
      className="asi-book-find__row asi-book-find__hit"
      data-kind={row.hit.kind}
      data-in-book={row.book === undefined ? undefined : ''}
      data-key={row.key}
      data-at={at}
      style={style}
      // The field keeps the focus, so the keys go on working in it.
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => onPick(at)}
    >
      <HitContent hit={row.hit} lead={lead} paged={row.book !== undefined} numbers={row.book === undefined ? numbers : undefined} />
    </div>
  );
});
