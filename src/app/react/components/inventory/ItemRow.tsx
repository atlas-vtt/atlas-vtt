import React, { useEffect, useId, useRef, useState } from 'react';
import { Backpack, Trash2, Users } from 'lucide-react';
import { Button } from '../../../packages/components/primitives/button';
import { LabelTooltip } from '../../../packages/components/primitives/tooltip';
import { EntriesMenu } from '../../../packages/components/shared/EntriesMenu';
import type { ContextMenuEntry } from '../context-menu/AtlasContextMenu';
import { t } from '../../../i18n';
import { LootInlineText } from '../loot/LootInlineText';
import { itemGlyph } from './itemGlyphs';
import { ItemGlyph } from './ItemGlyph';
import { ItemText } from './ItemText';
import { QuantityField } from './QuantityField';
import { toneOf, weightOf, type HeldStack, type InventoryRow, type WornSlot } from './inventoryRows';

/** Another inventory of the campaign, as a row offers it. */
export interface Destination {
  readonly name: string;
  /** The party's, which everyone shares. */
  readonly party: boolean;
  readonly onMove: (stack: HeldStack) => void;
}

export interface ItemRowActions {
  readonly disabled: boolean;
  /** Who of the players added it; null for the GM's own. It stands under the item's text. */
  readonly addedBy: (stack: HeldStack) => string | null;
  /** The most copies a stack may hold. */
  readonly most: (stack: HeldStack) => number;
  /** How many copies more, or fewer below 0. */
  readonly onQuantity: (stack: HeldStack, change: number) => void;
  /** The character's slots and what puts an item into one or takes it off (null); none for the party, which wears nothing. */
  readonly wear?: { readonly slots: readonly WornSlot[]; readonly onEquip: (stack: HeldStack, slot: string | null) => void } | undefined;
  /** Where an item can go instead. */
  readonly destinations: readonly Destination[];
  readonly onRemove: (stack: HeldStack) => void;
}

/** The mark before an item: filled while it is worn, when a press takes it off; empty, it opens the slots. */
function WornMark({ row: { stack, slot }, wear, disabled }: { readonly row: InventoryRow; readonly wear: NonNullable<ItemRowActions['wear']>; readonly disabled: boolean }): React.JSX.Element {
  const { name } = stack.item;
  const button = useRef<HTMLButtonElement>(null);
  const used = useRef(false);
  // The mark for what is worn is another button than the one that opens the slots: it takes over the focus.
  useEffect(() => {
    if (used.current) button.current?.focus();
    used.current = false;
  }, [slot]);
  const equip = (to: string | null): void => {
    used.current = true;
    wear.onEquip(stack, to);
  };
  const mark = (onClick?: () => void): React.JSX.Element => (
    <button ref={button} type="button" className="atlas-inventory-item__mark" aria-pressed={slot !== null} disabled={disabled || wear.slots.length === 0} {...(onClick && { onClick })} />
  );
  if (slot !== null) return <LabelTooltip label={t('inventory.takeOff', { item: name })}>{mark(() => equip(null))}</LabelTooltip>;
  const slots = (): ContextMenuEntry[] => wear.slots.map(({ id, name: label, item }) => ({
    type: 'item', label, ...(item !== null && { detail: item.name }), onClick: () => equip(id),
  }));
  return <EntriesMenu label={t('inventory.equip', { item: name })} align="start" entries={slots}>{mark()}</EntriesMenu>;
}

const signOf = ({ party }: Destination): string => (party ? 'users' : 'backpack');

/** One copy or all of a stack; a single thing just goes. */
const copiesOf = (stack: HeldStack, { onMove }: Destination): ContextMenuEntry[] => [
  { type: 'item', label: t('inventory.moveOne'), onClick: () => onMove({ ...stack, ids: stack.ids.slice(-1) }) },
  { type: 'item', label: t('inventory.moveAll', { count: stack.ids.length }), onClick: () => onMove(stack) },
];

/** Hands an item to another inventory: at the press where there is one place it can go and one of it, else through a menu. */
function MoveButton({ stack, destinations }: { readonly stack: HeldStack; readonly destinations: readonly Destination[] }): React.JSX.Element | null {
  const [first, ...others] = destinations;
  if (first === undefined) return null;
  const single = stack.ids.length === 1;
  const Sign = first.party ? Users : Backpack;
  const button = (onClick?: () => void): React.JSX.Element => (
    <Button variant="ghost" size="icon" className="atlas-inventory-item__action" {...(onClick && { onClick })}><Sign /></Button>
  );
  if (others.length === 0) {
    const label = t('inventory.moveItemTo', { item: stack.item.name, name: first.name });
    return single
      ? <LabelTooltip label={label}>{button(() => first.onMove(stack))}</LabelTooltip>
      : <EntriesMenu label={label} entries={() => copiesOf(stack, first)}>{button()}</EntriesMenu>;
  }
  const entries = (): ContextMenuEntry[] => destinations.map((to) => (single
    ? { type: 'item', label: to.name, icon: signOf(to), onClick: () => to.onMove(stack) }
    : { type: 'submenu', label: to.name, icon: signOf(to), children: copiesOf(stack, to) }));
  return <EntriesMenu label={t('inventory.moveItem', { item: stack.item.name })} entries={entries}>{button()}</EntriesMenu>;
}

interface ItemRowProps extends ItemRowActions {
  readonly row: InventoryRow;
  /** Whether the list has a column for rarities. */
  readonly ranked: boolean;
}

/** One line for one item, or for its copies: its name opens what it says below it. Kept while the list is searched, which would else draw 200 anew with every letter. */
export const ItemRow = React.memo(function ItemRow({ row, ranked, disabled, addedBy, most, onQuantity, wear, destinations, onRemove }: ItemRowProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const textId = useId();
  const { stack, slot } = row;
  const { item, ids } = stack;
  const added = open ? addedBy(stack) : null;
  const about = [slot, item.type, weightOf(item)].filter((text) => text !== null);
  const folded = [item.rarity, item.price].filter((text) => text !== null);
  return (
    <tbody className="atlas-inventory-item" data-open={open || undefined} data-worn={slot !== null || undefined} data-rarity={toneOf(item) ?? undefined}>
      <tr>
        {wear !== undefined && <td className="atlas-inventory-item__worn"><WornMark row={row} wear={wear} disabled={disabled} /></td>}
        <td className="atlas-inventory-item__picture"><ItemGlyph name={itemGlyph(item)} /></td>
        <td className="atlas-inventory-item__main">
          <button type="button" className="atlas-inventory-item__open" aria-label={item.name} aria-describedby={`${textId}-about`} aria-expanded={open} aria-controls={textId} onClick={() => setOpen((shown) => !shown)}>
            <span className="atlas-inventory-item__name">{item.name}</span>
            <span id={`${textId}-about`} className="atlas-inventory-item__about">
              {about.map((text, index) => <React.Fragment key={index}>{index > 0 && ' · '}<LootInlineText text={text} /></React.Fragment>)}
              {folded.map((text, index) => <span key={`folded-${index}`} className="atlas-inventory-item__folded">{about.length + index > 0 && ' · '}<LootInlineText text={text} /></span>)}
            </span>
          </button>
        </td>
        <td className="atlas-inventory-item__quantity">
          {slot === null && <QuantityField name={item.name} value={ids.length} max={most(stack)} disabled={disabled} onChange={(change) => onQuantity(stack, change)} />}
        </td>
        {ranked && <td className="atlas-inventory-item__rarity">{item.rarity !== null && <LootInlineText text={item.rarity} />}</td>}
        <td className="atlas-inventory-item__value">{item.price !== null && <LootInlineText text={item.price} />}</td>
        <td className="atlas-inventory-item__actions">
          {!disabled && (
            <span>
              <MoveButton stack={stack} destinations={destinations} />
              <LabelTooltip label={t('inventory.removeItem', { item: item.name })}>
                <Button variant="ghost" size="icon" className="atlas-inventory-item__action atlas-inventory-item__action--remove" onClick={() => onRemove(stack)}><Trash2 /></Button>
              </LabelTooltip>
            </span>
          )}
        </td>
      </tr>
      {open && (
        <tr id={textId} className="atlas-inventory-item__text">
          <td colSpan={wear === undefined ? 1 : 2} />
          <td colSpan={ranked ? 5 : 4}>
            <ItemText item={item} />
            {added !== null && <p className="atlas-inventory-text__added">{added}</p>}
          </td>
        </tr>
      )}
    </tbody>
  );
});
