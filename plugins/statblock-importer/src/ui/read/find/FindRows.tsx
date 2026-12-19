import { usePageNumbers } from '../PageNumbersContext';
import React from 'react';
import { t } from '../../../i18n';
import type { BookSearchHit, TextLineHit } from '../../../read/searchModel';
import { cutLine, type FindRow, type FindSection } from './findList';

/** The rows of the search's list: a section's name, a page's head over its lines, and the results themselves. */

const SECTION_LABELS: Record<FindSection, 'book.find.statblocks' | 'book.find.titles' | 'book.find.text'> = {
  statblocks: 'book.find.statblocks',
  titles: 'book.find.titles',
  text: 'book.find.text',
};

/** A line of the text: what leads up to the match kept short and cut at its start, the match and what follows cut at the row's end. */
function TextLine({ hit, lead }: { hit: TextLineHit; lead: number }): React.JSX.Element {
  const cut = cutLine(hit, lead);
  return (
    <span className="asi-book-find__line">
      {cut.lead !== '' && <span className="asi-book-find__lead"><span>{cut.lead}</span></span>}
      <span className="asi-book-find__rest">
        {cut.rest.map((part, index) => (part.match ? <mark key={index}>{part.text}</mark> : <React.Fragment key={index}>{part.text}</React.Fragment>))}
      </span>
    </span>
  );
}

function HitContent({ hit, lead }: { hit: BookSearchHit; lead: number }): React.JSX.Element {
  const numbers = usePageNumbers();
  if (hit.kind === 'text') return <TextLine hit={hit} lead={lead} />;
  if (hit.kind === 'page') return <span className="asi-book-find__label">{t('book.find.goToPage', { page: numbers.label(hit.page) })}</span>;
  return (
    <>
      <span className="asi-book-find__label">{hit.kind === 'statblock' ? hit.name : hit.title}</span>
      <span className="asi-book-find__page">{t('book.find.page', { page: numbers.label(hit.page) })}</span>
    </>
  );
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
        <span>{t('book.pageLabel', { page: numbers.label(row.page) })}</span>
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
      data-key={row.key}
      data-at={at}
      style={style}
      // The field keeps the focus, so the keys go on working in it.
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => onPick(at)}
    >
      <HitContent hit={row.hit} lead={lead} />
    </div>
  );
});
