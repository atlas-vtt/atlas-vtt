import React, { forwardRef } from 'react';
import { Search, X } from 'lucide-react';
import { t } from '../../i18n';
import { LabelTooltip } from '../common/primitives';
import { focusPages } from './pagesFocus';

export type SideList = 'contents' | 'bookmarks' | 'highlights';

interface SideSearchProps {
  readonly list: SideList;
  readonly ariaLabel?: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** Enter: to the list's first result. */
  readonly onEnter: () => void;
  /** ArrowDown: into the list's first row. */
  readonly onDown: () => void;
  /** What stands at the row's end, after the search: the list's own switch. */
  readonly end?: React.ReactNode;
}

/**
 * A list's search in the side panel: an icon and a field drawn on nothing, which a press only puts the caret in, and
 * while it holds text the way to clear it. Escape clears the text, and an empty field gives the focus back to the
 * pages; either way it stays with the book, also in a box of Atlas's DM screen.
 */
export const SideSearch = forwardRef<HTMLInputElement, SideSearchProps>(function SideSearch({ list, ariaLabel, value, onChange, onEnter, onDown, end }, ref): React.JSX.Element {
  const clear = t('reader.side.search.clear');
  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') onEnter();
    else if (event.key === 'ArrowDown') onDown();
    else if (event.key === 'Escape') {
      if (value !== '') onChange('');
      else focusPages(event.currentTarget);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };
  return (
    <div className="asi-reader-side__search">
      <Search aria-hidden />
      <input
        ref={ref}
        type="text"
        enterKeyHint="search"
        className="asi-reader-side__search-field"
        value={value}
        placeholder={t('reader.side.search')}
        aria-label={ariaLabel ?? t(`reader.side.search.${list}`)}
        spellCheck={false}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
      />
      {value !== '' && (
        <LabelTooltip label={clear}>
          <button type="button" className="asi-reader-side__search-clear" aria-label={clear} onClick={(event) => {
            onChange('');
            // The field keeps the focus the button had, which would go as the button does.
            event.currentTarget.closest('.asi-reader-side__search')?.querySelector('input')?.focus();
          }}><X aria-hidden /></button>
        </LabelTooltip>
      )}
      {end}
    </div>
  );
});
