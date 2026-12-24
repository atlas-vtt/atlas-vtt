import React, { useId, useState } from 'react';
import { ActionsMenuButton } from '../../../packages/components/shared/ActionsMenuButton';
import { LootInlineText } from '../loot/LootInlineText';
import type { ContextMenuEntry } from '../context-menu/AtlasContextMenu';
import { t } from '../../../i18n';
import { ItemText } from './ItemText';
import { QuantityField } from './QuantityField';
import { weightOf, type HeldStack } from './inventoryRows';

/** A row of the table: what lies in a slot, or copies of an item carried. */
export interface InventoryRow {
  readonly stack: HeldStack;
  /** The slot it is worn in; none for what is carried. */
  readonly slot?: string;
}

interface InventoryTableProps {
  readonly rows: readonly InventoryRow[];
  readonly labelledBy: string;
  readonly disabled: boolean;
  /** Who of the players added it; null for the GM's own. It stands under the item's text. */
  readonly addedBy: (stack: HeldStack) => string | null;
  /** The most copies a stack may hold; without it the rows count nothing (what is worn is one of a kind). */
  readonly most?: (stack: HeldStack) => number;
  /** How many copies more, or fewer below 0. */
  readonly onQuantity?: (stack: HeldStack, change: number) => void;
  readonly actions: (stack: HeldStack) => ContextMenuEntry[];
}

/** The columns a table has: only those some row says something in. */
interface Columns {
  readonly slot: boolean;
  readonly quantity: boolean;
  readonly kind: boolean;
  readonly rarity: boolean;
  readonly weight: boolean;
  readonly value: boolean;
}

function Row({ row, columns, addedBy, most, disabled, onQuantity, actions }: Omit<InventoryTableProps, 'rows' | 'labelledBy'> & { readonly row: InventoryRow; readonly columns: Columns }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const textId = useId();
  const { stack, slot } = row;
  const { item, ids } = stack;
  const added = open ? addedBy(stack) : null;
  const cell = (shown: boolean, kind: string, text: string | null): React.ReactNode => shown && <td className={`atlas-inventory-table__${kind}`}>{text !== null && <LootInlineText text={text} />}</td>;
  return (
    <tbody className="atlas-inventory-table__item" data-open={open || undefined}>
      <tr>
        {columns.slot && <td className="atlas-inventory-table__slot">{slot}</td>}
        <td className="atlas-inventory-table__name">
          <button type="button" aria-expanded={open} aria-controls={textId} onClick={() => setOpen((shown) => !shown)}>{item.name}</button>
        </td>
        {columns.quantity && (
          <td className="atlas-inventory-table__quantity">
            <QuantityField name={item.name} value={ids.length} max={most?.(stack) ?? ids.length} disabled={disabled} onChange={(change) => onQuantity?.(stack, change)} />
          </td>
        )}
        {cell(columns.kind, 'kind', item.type)}
        {cell(columns.rarity, 'rarity', item.rarity)}
        {cell(columns.weight, 'weight', weightOf(item))}
        {cell(columns.value, 'value', item.price)}
        <td className="atlas-inventory-table__actions">
          {!disabled && <ActionsMenuButton label={t('inventory.actions', { item: item.name })} entries={actions(stack)} className="atlas-inventory-table__menu" />}
        </td>
      </tr>
      {open && (
        <tr id={textId} className="atlas-inventory-table__text">
          {columns.slot && <td />}
          <td colSpan={8}>
            <ItemText item={item} />
            {added !== null && <p className="atlas-inventory-text__added">{added}</p>}
          </td>
        </tr>
      )}
    </tbody>
  );
}

/** Items as a calm table: a row's name opens what the item says below it, its menu holds what can be done with it. */
export function InventoryTable({ rows, labelledBy, ...props }: InventoryTableProps): React.JSX.Element {
  const says = (read: (row: InventoryRow) => string | null | undefined): boolean => rows.some((row) => Boolean(read(row)));
  const columns: Columns = {
    slot: says((row) => row.slot),
    quantity: props.onQuantity !== undefined,
    kind: says(({ stack }) => stack.item.type),
    rarity: says(({ stack }) => stack.item.rarity),
    weight: says(({ stack }) => weightOf(stack.item)),
    value: says(({ stack }) => stack.item.price),
  };
  return (
    <table className="atlas-inventory-table" aria-labelledby={labelledBy}>
      <thead>
        <tr>
          {columns.slot && <th scope="col" className="atlas-inventory-table__slot">{t('inventory.slot')}</th>}
          <th scope="col" className="atlas-inventory-table__name">{t('inventory.name')}</th>
          {columns.quantity && <th scope="col" className="atlas-inventory-table__quantity">{t('inventory.quantity')}</th>}
          {columns.kind && <th scope="col" className="atlas-inventory-table__kind">{t('inventory.kind')}</th>}
          {columns.rarity && <th scope="col" className="atlas-inventory-table__rarity">{t('inventory.rarity')}</th>}
          {columns.weight && <th scope="col" className="atlas-inventory-table__weight">{t('inventory.weight')}</th>}
          {columns.value && <th scope="col" className="atlas-inventory-table__value">{t('inventory.value')}</th>}
          <td className="atlas-inventory-table__actions" />
        </tr>
      </thead>
      {rows.map((row) => <Row key={row.stack.ids[0]} row={row} columns={columns} {...props} />)}
    </table>
  );
}
