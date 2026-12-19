import { usePageNumbers } from './PageNumbersContext';
import React, { useRef } from 'react';
import { useTextCut } from '../common/useTextCut';
import { Pencil, X } from 'lucide-react';
import { t } from '../../i18n';
import type { BookmarkEntry } from '../../read/bookmarks';
import { MatchedText } from './MatchedText';
import { Button, LabelTooltip } from '../common/primitives';
import { NameField, useFocusAfterNaming, type NamingEnd } from './NameField';

const NO_WORDS: readonly string[] = [];

interface BookmarkRowProps {
  readonly entry: BookmarkEntry;
  /** A search's words, set apart where its page and name show them. */
  readonly words?: readonly string[];
  /** Its name is being typed. */
  readonly naming: boolean;
  readonly onGo: () => void;
  readonly onName: () => void;
  /** The typing ended: with a name to keep, or `null` where it was given up. */
  readonly onNamed: (name: string | null, by: NamingEnd) => void;
  readonly onRemove: () => void;
}

/**
 * One bookmark: its page and its name, which lead to the page, or its name being typed; the ways to rename it and to
 * take it off show while the row is pointed at, and not while its name is typed.
 */
export function BookmarkRow({ entry, words = NO_WORDS, naming, onGo, onName, onNamed, onRemove }: BookmarkRowProps): React.JSX.Element {
  const page = t('book.find.page', { page: usePageNumbers().label(entry.page) });
  const rename = t('book.bookmarks.rename');
  const remove = t('book.bookmarks.remove');
  const focus = useFocusAfterNaming(naming);
  const name = useRef<HTMLSpanElement>(null);
  // A name too long for the row is cut: then the tooltip shows it whole.
  const cut = useTextCut(name, naming ? null : entry.name);
  return (
    <li className="asi-book-marks__row" data-naming={naming || undefined}>
      {naming ? (
        <div className="asi-book-marks__go asi-book-marks__naming">
          <span className="asi-book-marks__page">{page}</span>
          <span className="asi-book-marks__name asi-book-marks__typing">
            <span aria-hidden="true">·</span>
            <NameField
              given={entry.given}
              label={t('book.bookmarks.name')}
              placeholder={t('book.bookmarks.namePlaceholder')}
              onNamed={(name, by) => {
                focus.ended(by);
                onNamed(name, by);
              }}
            />
          </span>
        </div>
      ) : (
        <LabelTooltip label={entry.name ?? page} describe shown={cut}>
          <button ref={focus.row} type="button" className="asi-book-marks__go" data-match={words.length > 0 ? '' : undefined} onClick={onGo}>
            <span className="asi-book-marks__page"><MatchedText text={page} words={words} /></span>
            {entry.name !== null && <span ref={name} className="asi-book-marks__name">· <MatchedText text={entry.name} words={words} /></span>}
          </button>
        </LabelTooltip>
      )}
      {!naming && (
        <>
          <LabelTooltip label={rename}>
            <Button type="button" variant="ghost" size="icon" className="asi-book-marks__action" aria-label={rename} onClick={onName}><Pencil aria-hidden /></Button>
          </LabelTooltip>
          <LabelTooltip label={remove}>
            <Button type="button" variant="ghost" size="icon" className="asi-book-marks__action asi-book-marks__remove" aria-label={remove} onClick={onRemove}><X aria-hidden /></Button>
          </LabelTooltip>
        </>
      )}
    </li>
  );
}
