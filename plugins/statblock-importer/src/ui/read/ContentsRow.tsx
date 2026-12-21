import React from 'react';
import { ChevronRight } from 'lucide-react';
import { t } from '../../i18n';
import type { OutlineEntry } from '../../source/pdfTypes';
import { Button } from '../common/primitives';
import { MatchedText } from './MatchedText';
import { usePageNumbers } from './PageNumbersContext';

const OUTLINE_INDENT_PX = 12;
/** An entry's indent, taken by its row inside its padding: the row and its highlight span the list at every depth. */
const INDENT = '--asi-outline-indent';
const NO_WORDS: readonly string[] = [];

export interface OutlineItem {
  readonly entry: OutlineEntry;
  readonly key: string;
}

interface ContentsRowProps {
  readonly item: OutlineItem;
  readonly depth: number;
  /** The entry the reader is at, or the entry above it shown where it is folded away. */
  readonly current: boolean;
  /** It matches the search; else it is above a match in the outline, and shown quieter. */
  readonly match: boolean;
  readonly words: readonly string[];
  /** Whether the entry can be opened and closed here, and whether it is open: `null` where it cannot. */
  readonly open: boolean | null;
  readonly index: number;
  readonly top: number;
  readonly measureRef: (element: HTMLLIElement | null) => void;
  readonly onPress: (item: OutlineItem) => void;
  readonly onFold: (key: string, open: boolean) => void;
}

/**
 * An entry of the contents: its name and printed page, which turn to it, and before them, where entries stand under it,
 * the chevron that opens and closes it. Under the chevron of each entry above it a hairline runs down the indent, as far
 * in as that entry's own indent. On the row, the Right arrow opens it and the Left arrow closes it, and neither turns a
 * page.
 */
export const ContentsRow = React.memo(function ContentsRow({ item, depth, current, match, words, open, index, top, measureRef, onPress, onFold }: ContentsRowProps): React.JSX.Element {
  const numbers = usePageNumbers();
  const { entry } = item;
  const marked = match ? words : NO_WORDS;
  const title = entry.title || t('reader.contents.untitled');
  const keys = (event: React.KeyboardEvent): void => {
    if (open === null || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    event.stopPropagation();
    if (open !== (event.key === 'ArrowRight')) onFold(item.key, !open);
  };
  return (
    <li
      ref={measureRef}
      data-index={index}
      className="asi-reader-side__tree-item"
      data-above={match ? undefined : ''}
      style={{ transform: `translateY(${top}px)`, ...(depth > 0 ? { [INDENT]: `${depth * OUTLINE_INDENT_PX}px` } : undefined) }}
    >
      {Array.from({ length: depth }, (_, level) => <span key={level} className="asi-reader-side__guide" aria-hidden style={{ marginInlineStart: `${level * OUTLINE_INDENT_PX}px` }} />)}
      {open !== null && (
        <Button type="button" variant="ghost" size="icon" tabIndex={-1} className="asi-reader-side__fold" aria-label={t(open ? 'reader.contents.close' : 'reader.contents.open', { title })} aria-expanded={open} onClick={() => onFold(item.key, !open)}>
          <ChevronRight aria-hidden />
        </Button>
      )}
      <button type="button" className="asi-reader-side__row" aria-current={current ? 'true' : undefined} aria-expanded={open ?? undefined} data-match={match && words.length > 0 ? '' : undefined} disabled={entry.page === null} onClick={() => onPress(item)} onKeyDown={keys}>
        <span className="asi-reader-side__text"><MatchedText text={title} words={marked} /></span>
        {entry.page !== null && <span className="asi-reader-side__page"><MatchedText text={numbers.label(entry.page)} words={marked} /></span>}
      </button>
    </li>
  );
});
