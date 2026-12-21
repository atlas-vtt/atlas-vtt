import React from 'react';
import { BookOpen } from 'lucide-react';
import { t } from '../../i18n';
import type { PageNumbers } from '../../read/pageNumbers';
import { pageShort } from '../read/find/pageNames';
import { NoteLines, TextLine } from '../read/find/FindRows';
import type { LibraryRow } from './libraryRows';

/** A book's cover, small, beside its name; the book's mark while it has none. */
function Cover({ src }: { src: string | null }): React.JSX.Element {
  return (
    <span className="asi-library-find__cover" aria-hidden="true">
      {src ? <img src={src} alt="" loading="lazy" decoding="async" draggable={false} /> : <BookOpen />}
    </span>
  );
}

/** What a row shows: a book with its cover and how much it holds, a result with its page, or the row that shows more. */
function RowContent({ row, cover, numbers, lead, total }: { row: LibraryRow; cover: string | null; numbers: PageNumbers | undefined; lead: number; total: number }): React.JSX.Element {
  if (row.kind === 'book') {
    return (
      <>
        <Cover src={cover} />
        <span className="asi-library-find__title">{row.book.title}</span>
        <span className="asi-book-find__tally">{t('book.find.tally', { count: row.book.count })}</span>
      </>
    );
  }
  if (row.kind === 'more') return <span className="asi-library-find__more">{row.more > 0 ? t('library.find.showAll', { count: total }) : t('library.find.showFewer')}</span>;
  const { hit } = row;
  return (
    <>
      {hit.kind === 'text' ? <TextLine parts={hit.parts} lead={lead} /> : hit.kind === 'note' ? <NoteLines hit={hit} lead={lead} /> : <span className="asi-book-find__label">{hit.title}</span>}
      <span className="asi-book-find__page">{pageShort(hit.page, numbers)}</span>
    </>
  );
}

export interface LibraryRowProps {
  readonly row: LibraryRow;
  readonly id: string;
  readonly index: number;
  readonly top: number;
  readonly current: boolean;
  /** For a book's row, its cover's address; `null` for none. */
  readonly cover: string | null;
  /** The book's page numbers, for a result's page. */
  readonly numbers: PageNumbers | undefined;
  /** For the row that shows more, how many results its book holds. */
  readonly total: number;
  readonly lead: number;
  readonly onPick: (index: number) => void;
  readonly onPoint: (index: number) => void;
}

export const LibraryRowView = React.memo(function LibraryRowView({ row, id, index, top, current, cover, numbers, total, lead, onPick, onPoint }: LibraryRowProps): React.JSX.Element {
  return (
    <div
      id={id}
      role="option"
      aria-selected={current}
      className="asi-library-find__row"
      data-kind={row.kind === 'hit' ? row.hit.kind : row.kind}
      data-index={index}
      style={{ transform: `translateY(${top}px)` }}
      onPointerMove={() => onPoint(index)}
      onClick={() => onPick(index)}
    >
      <RowContent row={row} cover={cover} numbers={numbers} lead={lead} total={total} />
    </div>
  );
});
