import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { App } from 'obsidian';
import { PenLine, Plus } from 'lucide-react';
import type { LootDraw } from '../../../loot/lootRoller';
import { revealInList } from '../../../utils/scrollWithin';
import { t } from '../../../i18n';
import { NewItemForm } from './NewItemForm';
import './add-item.scss';
import { foundItems, useVaultItems } from './useVaultItems';

interface AddItemProps {
  readonly app: App;
  readonly onAdd: (draw: LootDraw) => void;
}

const detailOf = (item: LootDraw): string => [item.type, item.rarity].filter(Boolean).join(' · ');

/** The list under the field: the vault's items the words find, then the way to write one by hand. */
function FoundItems({ items, query, listId, onAdd, onWrite, keys }: { readonly items: readonly LootDraw[]; readonly query: string; readonly listId: string; readonly onAdd: (draw: LootDraw) => void; readonly onWrite: () => void; readonly keys: React.RefObject<((event: React.KeyboardEvent) => void) | null> }): React.JSX.Element {
  const found = useMemo(() => foundItems(items, query), [items, query]);
  const [active, setActive] = useState(0);
  const [searched, setSearched] = useState(query);
  // Other words start at the first find again, in the list that stands there: one built anew for each letter would open anew with each.
  if (searched !== query) {
    setSearched(query);
    setActive(0);
  }
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = list.current?.children[active];
    if (row) revealInList(row);
  }, [active, query]);
  const choose = (index: number): void => {
    const item = found[index];
    if (item === undefined) onWrite();
    else onAdd(item);
  };
  keys.current = (event) => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step === 0 && event.key !== 'Enter') return;
    event.preventDefault();
    if (step === 0) choose(active);
    else setActive((index) => (index + step + found.length + 1) % (found.length + 1));
  };
  const row = (index: number, content: React.ReactNode, key: string): React.JSX.Element => (
    <button
      key={key} type="button" role="option" tabIndex={-1} aria-selected={index === active} className={`atlas-inventory-add__option${index === active ? ' atlas-focused' : ''}`}
      onMouseMove={() => setActive(index)} onMouseDown={(event) => event.preventDefault()} onClick={() => choose(index)}
    >
      {content}
    </button>
  );
  return (
    <div ref={list} id={listId} role="listbox" className="atlas-inventory-add__list">
      {found.map((item, index) => row(index, (
        <>
          <span className="atlas-inventory-add__name">{item.name}</span>
          <span className="atlas-inventory-add__detail">{detailOf(item)}</span>
        </>
      ), item.notePath))}
      {row(found.length, (
        <>
          <PenLine aria-hidden="true" />
          <span className="atlas-inventory-add__name">{t('inventory.write', { name: query.trim() })}</span>
        </>
      ), 'write')}
    </div>
  );
}

/** The vault's items, read once the field is in use: running every loot base costs too much for a tab that only shows. */
function VaultItems({ app, children }: { readonly app: App; readonly children: (items: readonly LootDraw[]) => React.JSX.Element }): React.JSX.Element {
  return children(useVaultItems(app));
}

/** Adds items: words find them among the vault's loot bases, and what is not there is written by hand. */
export function AddItem({ app, onAdd }: AddItemProps): React.JSX.Element {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [writing, setWriting] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const keys = useRef<((event: React.KeyboardEvent) => void) | null>(null);
  const listId = useId();
  const searching = open && query.trim() !== '';

  if (writing !== null) {
    const done = (): void => {
      setWriting(null);
      setQuery('');
    };
    return (
      <NewItemForm
        name={writing}
        onCancel={done}
        onAdd={(draw) => {
          onAdd(draw);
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
        aria-expanded={searching} aria-controls={listId} aria-autocomplete="list" spellCheck={false}
        onFocus={() => setOpen(true)}
        onChange={(event) => {
          setQuery(event.currentTarget.value);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && searching) {
            event.stopPropagation();
            setQuery('');
          } else if (searching) keys.current?.(event);
        }}
      />
      {open && (
        <VaultItems app={app}>
          {(items) => (searching ? (
            <FoundItems
              items={items} query={query} listId={listId} keys={keys}
              onAdd={(draw) => {
                onAdd(draw);
                // Kept in the field and selected: the next item is typed over it, the same one added again with Enter.
                field.current?.select();
              }}
              onWrite={() => setWriting(query.trim())}
            />
          ) : <></>)}
        </VaultItems>
      )}
    </div>
  );
}
