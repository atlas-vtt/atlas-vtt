import React, { useCallback, useId, useState } from 'react';
import { Backpack, Trash2, Users } from 'lucide-react';
import { Button } from '../../../packages/components/primitives/button';
import { LabelTooltip } from '../../../packages/components/primitives/tooltip';
import { EntriesMenu } from '../../../packages/components/shared/EntriesMenu';
import { MenuIcon, type ContextMenuEntry } from '../context-menu/AtlasContextMenu';
import { t } from '../../../i18n';
import { LootInlineText } from '../loot/LootInlineText';
import { itemGlyph } from './itemGlyphs';
import { ItemGlyph } from './ItemGlyph';
import { ItemCard } from './ItemCard';
import { QuantityField } from './QuantityField';
import { toneOf, weightOf, type HeldStack, type InventoryRow, type WornSlot } from './inventoryRows';

/** Another inventory of the campaign, as a row offers it. */
export interface Destination {
  readonly name: string;
  /** The party's, which everyone shares. */
  readonly party: boolean;
  /** Moves that many copies. */
  readonly onMove: (stack: HeldStack, count: number) => void;
}

export interface ItemRowActions {
  readonly disabled: boolean;
  /** Who of the players added it; null for the GM's own. It stands under the item's text. */
  readonly addedBy: (stack: HeldStack) => string | null;
  /** The most copies a stack may hold. */
  readonly most: (stack: HeldStack) => number;
  /** How many copies more, or fewer below 0. */
  readonly onQuantity: (stack: HeldStack, change: number) => void;
  /** The character's slots and what puts a copy into one or takes it off (null), answering which; none for the party, which wears nothing. */
  readonly wear?: { readonly slots: readonly WornSlot[]; readonly onEquip: (stack: HeldStack, slot: string | null) => string | null } | undefined;
  /** Where an item can go instead. */
  readonly destinations: readonly Destination[];
  readonly onRemove: (stack: HeldStack) => void;
}

/** The mark before an item: filled while it is worn, when a press takes it off; empty, it opens the slots. */
function WornMark({ row: { stack, slot }, wear, disabled }: { readonly row: InventoryRow; readonly wear: NonNullable<ItemRowActions['wear']>; readonly disabled: boolean }): React.JSX.Element {
  const { name } = stack.item;
  const mark = (onClick?: () => void): React.JSX.Element => (
    <button type="button" className="atlas-inventory-item__mark" data-worn={slot === null ? undefined : ''} disabled={disabled || wear.slots.length === 0} {...(onClick && { onClick })} />
  );
  if (slot !== null) return <LabelTooltip label={t('inventory.takeOff', { item: name })}>{mark(() => wear.onEquip(stack, null))}</LabelTooltip>;
  const slots = (): ContextMenuEntry[] => wear.slots.map(({ id, name: label, item }) => ({
    type: 'item', label, ...(item !== null && { detail: item.name }), onClick: () => wear.onEquip(stack, id),
  }));
  return <EntriesMenu label={t('inventory.equip', { item: name })} align="start" entries={slots}>{mark()}</EntriesMenu>;
}

const signOf = ({ party }: Destination): string => (party ? 'users' : 'backpack');

/** One copy or all of a stack; a single thing just goes. */
const copiesOf = (stack: HeldStack, { onMove }: Destination): ContextMenuEntry[] => [
  { type: 'item', label: t('inventory.moveOne'), onClick: () => onMove(stack, 1) },
  { type: 'item', label: t('inventory.moveAll', { count: stack.ids.length }), onClick: () => onMove(stack, stack.ids.length) },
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
      ? <LabelTooltip label={label}>{button(() => first.onMove(stack, 1))}</LabelTooltip>
      : <EntriesMenu label={label} entries={() => copiesOf(stack, first)}>{button()}</EntriesMenu>;
  }
  const entries = (): ContextMenuEntry[] => destinations.map((to) => (single
    ? { type: 'item', label: to.name, leading: <MenuIcon name={signOf(to)} />, onClick: () => to.onMove(stack, 1) }
    : { type: 'submenu', label: to.name, icon: signOf(to), children: copiesOf(stack, to) }));
  return <EntriesMenu label={t('inventory.moveItem', { item: stack.item.name })} entries={entries}>{button()}</EntriesMenu>;
}

interface ItemRowProps extends ItemRowActions {
  readonly row: InventoryRow;
  /** Whether the list has a column for rarities. */
  readonly ranked: boolean;
}

/** What a press on a line meets: one of its controls, the item itself, or something over the page, whose events React brings here too. */
function pressedOn({ target, currentTarget }: React.MouseEvent): 'item' | 'control' | 'above' {
  const element = target as Element;
  if (!currentTarget.contains(element)) return 'above';
  return element.closest('button:not(.atlas-inventory-item__open), input') === null ? 'item' : 'control';
}

/** One line for one item, or for its copies: pressed anywhere but on its controls, it opens the item's card. Kept while the list is searched, which would else draw 200 anew with every letter. */
export const ItemRow = React.memo(function ItemRow({ row, ranked, disabled, addedBy, most, onQuantity, wear, destinations, onRemove }: ItemRowProps): React.JSX.Element {
  /** The name the open card hangs from, and whether a key opened it. */
  const [open, setOpen] = useState<{ readonly anchor: HTMLElement; readonly byKey: boolean } | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const aboutId = useId();
  const { stack, slot } = row;
  const { item, ids } = stack;
  const about = [slot, item.type, weightOf(item)].filter((text) => text !== null);
  const folded = [item.rarity, item.price].filter((text) => text !== null);
  return (
    <tbody className="atlas-inventory-item" data-item={ids[0]} data-worn={slot !== null || undefined} data-rarity={toneOf(item) ?? undefined}>
      <tr
        data-open={open === null ? undefined : ''}
        onPointerDown={(event) => pressedOn(event) === 'control' && close()}
        onClick={(event) => {
          if (pressedOn(event) !== 'item') return;
          const anchor = event.currentTarget.querySelector<HTMLElement>('.atlas-inventory-item__open');
          setOpen(open === null && anchor !== null ? { anchor, byKey: event.detail === 0 } : null);
        }}
      >
        {wear !== undefined && <td className="atlas-inventory-item__worn"><WornMark row={row} wear={wear} disabled={disabled} /></td>}
        <td className="atlas-inventory-item__picture"><ItemGlyph name={itemGlyph(item)} /></td>
        <td className="atlas-inventory-item__main">
          <button type="button" className="atlas-inventory-item__open" aria-label={item.name} aria-describedby={aboutId} aria-haspopup="dialog" aria-expanded={open !== null}>
            <span className="atlas-inventory-item__name">{item.name}</span>
            <span id={aboutId} className="atlas-inventory-item__about">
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
          {open !== null && <ItemCard item={item} added={addedBy(stack)} anchor={open.anchor} takesFocus={open.byKey} onClose={close} />}
        </td>
      </tr>
    </tbody>
  );
});
