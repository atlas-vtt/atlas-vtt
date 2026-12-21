import React, { useMemo } from 'react';
import { BookOpen, ChevronDown } from 'lucide-react';
import { t } from '../../i18n';
import type { PageNumbers } from '../../read/pageNumbers';
import type { SnippetPart } from '../../read/searchModel';
import { cleanParts, cleanTitle } from '../../read/snippetClean';
import { pageShort } from '../read/find/pageNames';
import { NoteLines, TextLine } from '../read/find/FindRows';
import type { LibraryRow } from './libraryRows';

const NO_PARTS: readonly SnippetPart[] = [];

/** A book's cover, small, beside its name; the book's mark while it has none. */
function Cover({ src }: { src: string | null }): React.JSX.Element {
  return (
    <span className="asi-library-find__cover" aria-hidden="true">
      {src ? <img src={src} alt="" loading="lazy" decoding="async" draggable={false} /> : <BookOpen />}
    </span>
  );
}

/** What follows a result, quieter: what kind of entry it is and how many it stands for. */
function Aside({ said }: { said: readonly (string | false)[] }): React.JSX.Element | null {
  const shown = said.filter((each): each is string => each !== false);
  return shown.length > 0 ? <span className="asi-library-find__aside">{shown.join(' · ')}</span> : null;
}

interface ContentProps {
  readonly row: LibraryRow;
  readonly cover: string | null;
  readonly missing?: boolean;
  readonly numbers: PageNumbers | undefined;
  readonly words: ReadonlySet<string>;
  readonly lead: number;
  readonly total: number;
}

/** What a row shows: a book with its cover and how much it holds, a section or a page of it with its page first, or the button that shows more. */
function RowContent({ row, cover, missing, numbers, words, lead, total }: ContentProps): React.JSX.Element {
  const cleanedTitle = useMemo(() => (row.kind === 'section' ? cleanTitle(row.hit.title) : ''), [row]);
  const cleanedParts = useMemo(() => (row.kind === 'page' ? cleanParts(row.hit.parts, words) : NO_PARTS), [row, words]);
  if (row.kind === 'book') {
    const isMissing = missing === true || row.book.missing === true;
    return (
      <>
        <Cover src={cover} />
        <span className="asi-library-find__book">
          <span className="asi-library-find__title">{row.book.title}</span>
          <span className="asi-library-find__matches">
            {t('library.find.matches', { count: row.book.count })}
            {isMissing && <span className="asi-library-find__missing">{t('library.pdfMissing')}</span>}
          </span>
        </span>
      </>
    );
  }
  if (row.kind === 'more') {
    return (
      <span className="asi-library-find__more" data-open={row.more === 0 || undefined}>
        {row.more > 0 ? t('library.find.showAll', { count: total }) : t('library.find.showFewer')}
        <ChevronDown aria-hidden="true" />
      </span>
    );
  }
  const page = <span className="asi-library-find__page">{pageShort(row.hit.page, numbers)}</span>;
  if (row.kind === 'section') {
    return (
      <>
        {page}
        <span className="asi-library-find__section">{cleanedTitle}</span>
        <Aside said={[t('library.find.section'), row.pages > 1 && t('library.find.pages', { count: row.pages })]} />
      </>
    );
  }
  if (row.kind === 'note') {
    return (
      <>
        {page}
        <NoteLines hit={row.hit} lead={lead} />
      </>
    );
  }
  return (
    <>
      {page}
      <TextLine parts={cleanedParts} lead={lead} />
      <Aside said={[row.contents && t('library.find.contents'), row.count > 1 && t('library.find.matches', { count: row.count })]} />
    </>
  );
}

export interface LibraryRowProps extends ContentProps {
  readonly id: string;
  readonly index: number;
  readonly top: number;
  readonly current: boolean;
  readonly onPick: (index: number) => void;
  readonly onPoint: (index: number) => void;
}

export const LibraryRowView = React.memo(function LibraryRowView({ row, id, index, top, current, cover, missing, numbers, words, total, lead, onPick, onPoint }: LibraryRowProps): React.JSX.Element {
  const isMissing = row.kind === 'book' && (missing === true || row.book.missing === true);
  return (
    <div
      id={id}
      role="option"
      aria-selected={current}
      className="asi-library-find__row"
      data-kind={row.kind === 'page' && row.contents ? 'contents' : row.kind}
      data-missing={isMissing || undefined}
      data-index={index}
      style={{ transform: `translateY(${top}px)` }}
      onPointerMove={() => onPoint(index)}
      onClick={() => onPick(index)}
    >
      <RowContent row={row} cover={cover} missing={isMissing} numbers={numbers} words={words} lead={lead} total={total} />
    </div>
  );
});
