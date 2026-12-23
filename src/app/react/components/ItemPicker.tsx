import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Search, SearchX } from 'lucide-react';
import { formatRelativeTime } from '../../utils/relativeTime';
import { t } from '../../i18n';
import { revealInList } from '../../utils/scrollWithin';

/** A row the picker offers. */
export interface PickerItem {
  /** What choosing the row hands back. */
  key: string;
  name: string;
  /** Where it lies, under its name. */
  detail: string;
  /** When it last changed, at the row's end. */
  time: number;
  /** Its icon or picture, in the row's square. */
  art: React.ReactNode;
}

interface ItemPickerProps {
  /** What the rows are, for the search's texts. */
  noun: 'notes' | 'bases' | 'books';
  /** The rows for what is typed, in their order. */
  rank: (query: string) => readonly PickerItem[];
  onSelect: (key: string) => void;
}

/** A search over rows to link, kept from the keyboard: arrows move through the rows, Enter chooses. */
export function ItemPicker({ noun, rank, onSelect }: ItemPickerProps): React.ReactElement {
  const searchLabelId = useId();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const items = useMemo(() => rank(query), [rank, query]);

  useEffect(() => {
    const row = listRef.current?.children[activeIndex];
    if (row) revealInList(row);
  }, [activeIndex]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (items.length === 0) return;
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActiveIndex((index) => (index + step + items.length) % items.length);
    } else if (e.key === 'Enter') {
      const item = items[activeIndex];
      if (item) onSelect(item.key);
    }
  };

  return (
    <div className="atlas-linked-note-picker">
      <div className="atlas-linked-note-search">
        <Search className="atlas-linked-note-search-icon" />
        <span id={searchLabelId} hidden>{t(`picker.search.${noun}`)}</span>
        <input
          type="text"
          placeholder={t(`picker.searchPlaceholder.${noun}`)}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={handleKeyDown}
          aria-labelledby={searchLabelId}
        />
      </div>

      <div className="atlas-linked-note-caption">
        <span>{query.trim() ? t('picker.results') : t('picker.recent')}</span>
        <span className="atlas-linked-note-count">{items.length}</span>
      </div>

      {items.length === 0 ? (
        <div className="atlas-linked-note-empty">
          <SearchX />
          <p>{t(`picker.none.${noun}`, { query: query.trim() })}</p>
        </div>
      ) : (
        <div className="atlas-linked-note-list" ref={listRef}>
          {items.map((item, index) => (
            <button
              key={item.key}
              type="button"
              className={`atlas-linked-note-item ${index === activeIndex ? 'atlas-focused' : ''}`}
              onClick={() => onSelect(item.key)}
              onMouseMove={() => setActiveIndex(index)}
            >
              <span className="atlas-linked-note-item-icon">{item.art}</span>
              <span className="atlas-linked-note-item-text">
                <span className="atlas-linked-note-item-name">{item.name}</span>
                <span className="atlas-linked-note-item-path">{item.detail}</span>
              </span>
              <span className="atlas-linked-note-item-date">{formatRelativeTime(item.time)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
