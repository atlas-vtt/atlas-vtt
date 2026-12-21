import React from 'react';
import { ChevronDown, ChevronUp, Library, Search, X } from 'lucide-react';
import { t } from '../../../i18n';
import { Button, LabelTooltip } from '../../common/primitives';

export interface FindFieldProps {
  readonly input: React.RefObject<HTMLInputElement | null>;
  readonly query: string;
  readonly placeholder: string;
  readonly listId: string;
  /** Whether the list shows, and the element of its current result. */
  readonly expanded: boolean;
  readonly activeId: string | undefined;
  /** Where the current result stands among all of them; `null` while there is none. */
  readonly count: { readonly at: number; readonly total: number } | null;
  readonly onQuery: (query: string) => void;
  readonly onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void;
  readonly onShow: () => void;
  readonly onStep: (by: 1 | -1) => void;
  readonly onClose: () => void;
  /** Whether all books are searched, and the way to change it; absent where there is only the one book. */
  readonly scope?: { readonly all: boolean; readonly onToggle: () => void };
  /** The pages the search is held to, named ("Page 12"), and the way to search the whole book; absent while it searches all of it. */
  readonly held?: { readonly name: string; readonly onWiden: () => void };
}

/** A button inside the field. A press of the pointer leaves the focus in the field, so Enter goes on walking the results. */
function FieldButton({ label, pressed, onClick, children }: { label: string; pressed?: boolean; onClick: () => void; children: React.ReactNode }): React.JSX.Element {
  return (
    <LabelTooltip label={label}>
      <Button type="button" variant="ghost" size="icon" className="asi-book-find__step" aria-label={label} aria-pressed={pressed} onMouseDown={(event) => event.preventDefault()} onClick={onClick}>{children}</Button>
    </LabelTooltip>
  );
}

/**
 * The search's field: the pages it is held to, what is typed, then where the current result stands among all ("3 of 41")
 * with the way to the one before and the next, the switch between this book and all books, and the way to close the search.
 */
export function FindField({ input, query, placeholder, listId, expanded, activeId, count, onQuery, onKeyDown, onShow, onStep, onClose, scope, held }: FindFieldProps): React.JSX.Element {
  return (
    <div className="asi-book-find__field">
      <Search aria-hidden />
      {held && (
        <LabelTooltip label={t('book.find.wholeBook')}>
          <Button type="button" variant="ghost" size="sm" className="asi-book-find__held" onMouseDown={(event) => event.preventDefault()} onClick={held.onWiden}>{held.name}</Button>
        </LabelTooltip>
      )}
      <input
        ref={input}
        type="text"
        role="combobox"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={expanded ? activeId : undefined}
        aria-label={placeholder}
        placeholder={placeholder}
        spellCheck={false}
        value={query}
        onChange={(event) => onQuery(event.target.value)}
        onClick={onShow}
        onKeyDown={onKeyDown}
      />
      {count && (
        <>
          <span className="asi-book-find__count" role="status">{t('book.find.count', { at: count.at + 1, total: count.total })}</span>
          <FieldButton label={t('book.find.previous')} onClick={() => onStep(-1)}><ChevronUp aria-hidden /></FieldButton>
          <FieldButton label={t('book.find.next')} onClick={() => onStep(1)}><ChevronDown aria-hidden /></FieldButton>
        </>
      )}
      {scope && <FieldButton label={t(scope.all ? 'book.find.thisBook' : 'book.find.allBooks')} pressed={scope.all} onClick={scope.onToggle}><Library aria-hidden /></FieldButton>}
      <FieldButton label={t('book.find.close')} onClick={onClose}><X aria-hidden /></FieldButton>
    </div>
  );
}
