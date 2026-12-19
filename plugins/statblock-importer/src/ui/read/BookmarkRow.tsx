import React from 'react';
import { Pencil, X } from 'lucide-react';
import { t } from '../../i18n';
import type { BookmarkEntry } from '../../read/bookmarks';
import { Button, LabelTooltip } from '../common/primitives';
import { NameField, useFocusAfterNaming, type NamingEnd } from './NameField';

interface BookmarkRowProps {
  readonly entry: BookmarkEntry;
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
export function BookmarkRow({ entry, naming, onGo, onName, onNamed, onRemove }: BookmarkRowProps): React.JSX.Element {
  const page = t('book.find.page', { page: entry.page + 1 });
  const rename = t('book.bookmarks.rename');
  const remove = t('book.bookmarks.remove');
  const focus = useFocusAfterNaming(naming);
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
        <button ref={focus.row} type="button" className="asi-book-marks__go" onClick={onGo}>
          <span className="asi-book-marks__page">{page}</span>
          {entry.name !== null && <span className="asi-book-marks__name">· {entry.name}</span>}
        </button>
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
