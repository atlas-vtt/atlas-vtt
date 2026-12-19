import React, { useMemo } from 'react';
import type { Rect } from '../../geometry/rect';
import { t } from '../../i18n';
import { pageReferences } from '../../read/pageReferences';
import type { ReaderPage } from '../../read/readerTypes';
import { LabelTooltip } from '../common/primitives';
import { usePageNumbers } from './PageNumbersContext';
import { rangeRects } from './pageText';
import { placed, type PageSize } from './placed';
import { useReader } from './ReaderContext';

interface Reference {
  readonly key: string;
  readonly rect: Rect;
  readonly target: number;
}

/**
 * The page references of a page's text ("see page 127", "pp. 12–14") as links to the pages they name, found once as
 * its text is read: only where the book's printed numbering is known, only to a page the book has, never to the page
 * itself. A press goes there, and the way back keeps where the reader was.
 */
export function PageReferenceLinks({ data, pageIndex, page }: { data: ReaderPage; pageIndex: number; page: PageSize }): React.JSX.Element | null {
  const numbers = usePageNumbers();
  const { go } = useReader();
  const references = useMemo((): Reference[] => {
    if (numbers.source === 'file') return [];
    return pageReferences(data.lines).flatMap((reference) => {
      const target = numbers.printedPage(reference.number);
      if (target === null || target === pageIndex) return [];
      return rangeRects(data, reference.from, reference.to).map((rect, at) => ({ key: `${reference.from}:${at}`, rect, target }));
    });
  }, [data, numbers, pageIndex]);
  if (references.length === 0) return null;
  return (
    <>
      {references.map((reference) => {
        const label = t('reader.link.toPage', { page: numbers.label(reference.target) });
        return (
          <LabelTooltip key={reference.key} label={label}>
            <button type="button" className="asi-reader-link asi-reader-reference" style={placed(reference.rect, page)} aria-label={label} onClick={() => go({ page: reference.target, top: null })} />
          </LabelTooltip>
        );
      })}
    </>
  );
}
