import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, Plus, Search } from 'lucide-react';
import type { Tag } from '../types';
import { tagPickerOptions } from '../utils/assetTags';
import { STANDING_LIST } from '../../../../keyboard/tooltipEscape';
import { t } from '../../../../i18n';
import { revealInList } from '../../../../utils/scrollWithin';

interface TagOptionListProps {
  tags: readonly Tag[];
  isChosen: (tag: Tag) => boolean;
  onToggle: (tag: Tag) => void;
  /** Creates and chooses a tag; false when it could not be created, and the name stays in the field. */
  onCreate: (name: string) => Promise<boolean>;
  /** What the list's tags are of, for screen readers. */
  listLabel: string;
}

/** Search field and tag list of a tag menu: toggles tags and creates new ones. */
export function TagOptionList({ tags, isChosen, onToggle, onCreate, listLabel }: TagOptionListProps): React.ReactElement {
  const [query, setQuery] = useState('');
  /** The highlighted row, once the arrow keys or the pointer moved it. */
  const [moved, setActive] = useState<number | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  // Tags chosen when the menu opened stay on top, so rows never jump while toggling.
  const [pinned] = useState(() => new Set(tags.filter(isChosen).map((tag) => tag.id)));
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const creating = useRef(false);
  const idPrefix = useId();

  const name = query.trim();
  const options = useMemo(() => tagPickerOptions(tags, pinned, name), [tags, pinned, name]);
  const canCreate = name !== '' && !tags.some((tag) => tag.name.toLowerCase() === name.toLowerCase());
  const rowCount = options.length + (canCreate ? 1 : 0);
  // Until then Enter means the tag typed in full, whichever tags that merely contain its name stand above it.
  const typed = options.findIndex((tag) => tag.name.toLowerCase() === name.toLowerCase());
  const activeIndex = Math.min(moved ?? Math.max(typed, 0), rowCount - 1);
  const optionId = (index: number): string => `${idPrefix}-option-${index}`;

  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const row = listRef.current?.querySelector('[data-active]');
    if (row) revealInList(row);
  }, [activeIndex]);

  const create = async (): Promise<void> => {
    if (!canCreate || creating.current) return;
    creating.current = true;
    setIsCreating(true);
    const created = await onCreate(name);
    creating.current = false;
    setIsCreating(false);
    // What was typed while the tag was being created stays.
    if (created) setQuery((current) => (current.trim() === name ? '' : current));
  };

  const choose = (index: number): void => {
    const tag = options[index];
    if (tag) onToggle(tag);
    else void create();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing) return;
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && rowCount > 0) {
      event.preventDefault();
      setActive((activeIndex + (event.key === 'ArrowDown' ? 1 : -1) + rowCount) % rowCount);
    } else if (event.key === 'Enter' && !event.defaultPrevented && rowCount > 0) {
      event.preventDefault();
      choose(activeIndex);
    }
  };

  return (
    <>
      <div className="atlas-asset-tag-menu__search">
        <Search aria-hidden />
        {/* Named without aria-label, which Obsidian shows as its own tooltip. */}
        <span id={`${idPrefix}-search-label`} hidden>{t('creator.searchTags')}</span>
        <span id={`${idPrefix}-list-label`} hidden>{listLabel}</span>
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded
          aria-controls={`${idPrefix}-list`}
          aria-activedescendant={rowCount > 0 ? optionId(activeIndex) : undefined}
          aria-labelledby={`${idPrefix}-search-label`}
          placeholder={t('am.tagPicker.placeholder')}
          spellCheck={false}
          autoComplete="off"
          value={query}
          onChange={(event) => { setQuery(event.target.value); setActive(null); }}
          onKeyDown={handleKeyDown}
        />
      </div>
      <div
        ref={listRef}
        id={`${idPrefix}-list`}
        role="listbox"
        {...STANDING_LIST}
        aria-multiselectable
        aria-labelledby={`${idPrefix}-list-label`}
        className="atlas-asset-tag-menu__list"
        // Clicks keep focus in the search field.
        onMouseDown={(event) => event.preventDefault()}
      >
        {options.map((tag, index) => {
          const chosen = isChosen(tag);
          return (
            <div
              key={tag.id}
              id={optionId(index)}
              role="option"
              aria-selected={chosen}
              data-active={index === activeIndex || undefined}
              className="atlas-ctx-item atlas-asset-tag-menu__option"
              onMouseMove={() => setActive(index)}
              onClick={() => onToggle(tag)}
            >
              <span className="atlas-asset-tag-menu__check">{chosen && <Check />}</span>
              <span className="atlas-asset-tag-menu__name">{tag.name}</span>
            </div>
          );
        })}
        {canCreate && (
          <div
            id={optionId(options.length)}
            role="option"
            aria-selected={false}
            aria-disabled={isCreating}
            data-active={activeIndex === options.length || undefined}
            className="atlas-ctx-item atlas-asset-tag-menu__option atlas-asset-tag-menu__option--create"
            onMouseMove={() => setActive(options.length)}
            onClick={() => { void create(); }}
          >
            <span className="atlas-asset-tag-menu__check"><Plus /></span>
            <span className="atlas-asset-tag-menu__name">{isCreating ? t('am.create.creating') : t('am.tagPicker.create', { name })}</span>
          </div>
        )}
        {rowCount === 0 && <div className="atlas-asset-tag-menu__empty">{t('am.tagPicker.empty')}</div>}
      </div>
    </>
  );
}
