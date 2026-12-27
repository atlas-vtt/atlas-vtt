import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { App } from 'obsidian';
import { PenLine, Plus } from 'lucide-react';
import { rarityTone } from '../../../loot/lootRarity';
import type { LootDraw } from '../../../loot/lootRoller';
import { revealInList } from '../../../utils/scrollWithin';
import { t } from '../../../i18n';
import { NewItemForm } from './NewItemForm';
import { QuantityField } from './QuantityField';
import './inventory-popover.scss';
import './add-item.scss';
import { itemGlyph } from './itemGlyphs';
import { ItemGlyph } from './ItemGlyph';
import { foundItems, useCollectionItems, useItemSources, type ItemSources } from './useCollectionItems';

interface AddItemProps {
  readonly app: App;
  /** The collections whose tables hold the items to choose from. */
  readonly collections: readonly string[];
  /** How many items more the inventory takes. */
  readonly room: number;
  /** Adds that many copies of an item. */
  readonly onAdd: (draw: LootDraw, count: number) => void;
}

interface FoundItemsProps extends Pick<AddItemProps, 'app'> {
  readonly sources: ItemSources;
  readonly onAdd: (draw: LootDraw) => void;
  readonly query: string;
  readonly listId: string;
  readonly onWrite: () => void;
  readonly keys: React.RefObject<((event: React.KeyboardEvent) => void) | null>;
}

/**
 * The list under the field: the tables' items the words find, all of them while there are no words, then the
 * way to write one by hand. The tables are read once it opens: running every loot base costs too much for a
 * tab that only shows.
 */
function FoundItems({ app, sources, query, listId, onAdd, onWrite, keys }: FoundItemsProps): React.JSX.Element {
  const { items, loaded } = useCollectionItems(app, sources);
  const found = useMemo(() => foundItems(items, query), [items, query]);
  const typed = query.trim() !== '';
  // Without words nothing is chosen yet, so Enter in an empty field adds nothing.
  const first = typed ? 0 : -1;
  const [active, setActive] = useState(first);
  const [searched, setSearched] = useState(query);
  // Other words start at the first find again, in the list that stands there: one built anew for each letter would open anew with each.
  if (searched !== query) {
    setSearched(query);
    setActive(first);
  }
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = list.current?.children[active];
    if (row) revealInList(row);
  }, [active, query]);
  const choose = (index: number): void => {
    const item = found[index];
    if (item !== undefined) onAdd(item);
    else if (typed) onWrite();
  };
  keys.current = (event) => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step === 0 && event.key !== 'Enter') return;
    event.preventDefault();
    const count = found.length + Number(typed);
    if (step === 0) choose(active);
    else if (count > 0) setActive((index) => (Math.max(index, step < 0 ? 0 : -1) + step + count) % count);
  };
  const row = (index: number, content: React.ReactNode, key: string, item?: LootDraw): React.JSX.Element => (
    <button
      key={key} type="button" role="option" tabIndex={-1} aria-selected={index === active} className={`atlas-inventory-option${index === active ? ' atlas-focused' : ''}`}
      data-rarity={item && (item.tone ?? rarityTone(item.rarity))}
      onMouseMove={() => setActive(index)} onMouseDown={(event) => event.preventDefault()} onClick={() => choose(index)}
    >
      {content}
    </button>
  );
  const says = !loaded ? t('preview.loading') : items.length === 0 ? t('inventory.noTables') : null;
  return (
    <div ref={list} id={listId} role="listbox" className="atlas-inventory-popover">
      {found.map((item, index) => row(index, (
        <>
          <ItemGlyph name={itemGlyph({ name: item.name, type: item.type ?? null })} />
          <span className="atlas-inventory-add__name">{item.name}</span>
          <span className="atlas-inventory-add__detail">{detailOf(item)}</span>
        </>
      ), `${item.notePath}\n${item.name}`, item))}
      {typed && row(found.length, (
        <>
          <PenLine aria-hidden="true" />
          <span className="atlas-inventory-add__name">{t('inventory.write', { name: query.trim() })}</span>
        </>
      ), 'write')}
      {says !== null && <p className="atlas-inventory-add__says">{says}</p>}
    </div>
  );
}

const detailOf = (item: LootDraw): string => [item.type, item.rarity].filter(Boolean).join(' · ');

/** Adds items: from the tables of the collections, found by words, or written by hand. */
export function AddItem({ app, collections, room, onAdd }: AddItemProps): React.JSX.Element {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [writing, setWriting] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const keys = useRef<((event: React.KeyboardEvent) => void) | null>(null);
  const listId = useId();
  const sources = useItemSources(app, collections);
  const [count, setCount] = useState(1);
  // The next item is one again: what was asked for this one is not meant for it.
  const add = (draw: LootDraw): void => {
    onAdd(draw, count);
    setCount(1);
  };
  const quantity = <QuantityField name={query.trim() || t('inventory.items')} value={count} max={Math.max(1, room)} disabled={false} live onChange={(change) => setCount(count + change)} />;

  if (writing !== null) {
    const done = (): void => {
      setWriting(null);
      setQuery('');
    };
    return (
      <NewItemForm
        name={writing}
        quantity={quantity}
        onCancel={done}
        onAdd={(draw) => {
          add(draw);
          done();
        }}
      />
    );
  }
  return (
    <div
      className="atlas-inventory-add"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <Plus aria-hidden="true" className="atlas-inventory-add__icon" />
      <input
        ref={field} type="text" role="combobox" className="atlas-inventory-add__field" aria-label={t('inventory.add')} placeholder={t('inventory.add')} value={query}
        aria-expanded={open} aria-controls={listId} aria-autocomplete="list" spellCheck={false}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(event) => {
          setQuery(event.currentTarget.value);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (!open) return;
          if (event.key === 'Escape') {
            event.stopPropagation();
            if (query === '') setOpen(false);
            else setQuery('');
          } else keys.current?.(event);
        }}
      />
      {/* The keys that choose an item and add it do so from the number too. */}
      <div className="atlas-inventory-add__quantity" onFocus={() => setOpen(true)} onKeyDown={(event) => (event.target as HTMLElement).matches('input') && keys.current?.(event)}>{quantity}</div>
      {open && (
        <FoundItems
          app={app} sources={sources} query={query} listId={listId} keys={keys}
          onAdd={(draw) => {
            add(draw);
            // Kept in the field and selected: the next item is typed over it, the same one added again with Enter.
            field.current?.focus();
            field.current?.select();
          }}
          onWrite={() => setWriting(query.trim())}
        />
      )}
    </div>
  );
}
