import React, { useId, useState } from 'react';
import { MAX_BOOK_TITLE, MAX_ITEM_TEXT } from '../../../online/protocol/index';
import type { LootDraw } from '../../../loot/lootRoller';
import { Button } from '../../../packages/components/primitives/button';
import { randomHex } from '../../../utils/randomHex';
import { t } from '../../../i18n';

interface NewItemFormProps {
  readonly name: string;
  /** The field for how many. */
  readonly quantity: React.ReactNode;
  readonly onAdd: (draw: LootDraw) => void;
  readonly onCancel: () => void;
}

const LINES = ['name', 'kind', 'rarity', 'value'] as const;
type Line = (typeof LINES)[number];

/** An item written by hand: its name, and what of the rest the GM cares to say. */
export function NewItemForm({ name, quantity, onAdd, onCancel }: NewItemFormProps): React.JSX.Element {
  const [lines, setLines] = useState<Record<Line, string>>({ name, kind: '', rarity: '', value: '' });
  const [text, setText] = useState('');
  const id = useId();
  const named = lines.name.trim() !== '';

  const add = (): void => {
    if (!named) return;
    const said = (line: Line): string => lines[line].trim();
    onAdd({
      id: randomHex(12), notePath: '', source: [], name: said('name'), properties: [],
      ...(said('kind') && { type: said('kind') }), ...(said('rarity') && { rarity: said('rarity') }), ...(said('value') && { price: said('value') }), ...(text.trim() && { description: text.trim() }),
    });
  };

  return (
    <form
      className="atlas-inventory-new"
      onSubmit={(event) => {
        event.preventDefault();
        add();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        onCancel();
      }}
    >
      {LINES.map((line) => (
        <label key={line} htmlFor={`${id}-${line}`} className={`atlas-inventory-new__line atlas-inventory-new__line--${line}`}>
          <span>{t(`inventory.${line}`)}</span>
          <input id={`${id}-${line}`} type="text" value={lines[line]} maxLength={MAX_BOOK_TITLE} autoFocus={line === 'kind'} onChange={(event) => setLines({ ...lines, [line]: event.target.value })} />
        </label>
      ))}
      <label htmlFor={`${id}-text`} className="atlas-inventory-new__line atlas-inventory-new__line--text">
        <span>{t('inventory.description')}</span>
        <textarea id={`${id}-text`} rows={3} value={text} maxLength={MAX_ITEM_TEXT} onChange={(event) => setText(event.target.value)} />
      </label>
      <div className="atlas-inventory-new__actions">
        {quantity}
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>{t('common.cancel')}</Button>
        <Button type="submit" size="sm" disabled={!named}>{t('inventory.addNew')}</Button>
      </div>
    </form>
  );
}
