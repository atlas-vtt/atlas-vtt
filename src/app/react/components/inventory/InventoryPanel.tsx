import React, { useId } from 'react';
import type { App } from 'obsidian';
import { addToInventory, canEditInventories, type InventoryPlace } from '../../../campaigns/inventory/campaignInventories';
import { CampaignPlayers } from '../../../campaigns/players/CampaignPlayers';
import { showNotice } from '../../../ui/notice';
import { MENU_SEPARATOR, type ContextMenuEntry } from '../context-menu/AtlasContextMenu';
import { t } from '../../../i18n';
import { AddItem } from './AddItem';
import { InventoryPurse } from './InventoryPurse';
import { InventoryTable } from './InventoryTable';
import { changePurse, changeQuantity, moveStack, mostOf, removeStack } from './inventoryEdits';
import { addedText, carriedStacks, wornRows, type HeldStack } from './inventoryRows';
import { useInventory } from './useInventory';
import './inventory.scss';

/** Another inventory of the campaign something can be moved to. */
export interface OtherInventory {
  readonly place: InventoryPlace;
  readonly name: string;
}

interface InventoryPanelProps {
  readonly app: App;
  readonly place: InventoryPlace;
  /** Where an item of this inventory can go instead. */
  readonly others: readonly OtherInventory[];
}

/**
 * One inventory as the GM keeps it: the purse, what is worn by slot, and what is carried, in the order
 * the players' page has them. Everything is changed where it stands, with a table running or without.
 */
export function InventoryPanel({ app, place, others }: InventoryPanelProps): React.JSX.Element {
  const book = useInventory(app, place);
  const id = useId();
  const disabled = !canEditInventories(app, place.campaignId);
  const worn = wornRows(book);
  const carried = carriedStacks(book);

  const addedBy = (stack: HeldStack): string | null => addedText(book, stack, CampaignPlayers.forApp(app)?.of(place.campaignId).players ?? []);

  const actions = (stack: HeldStack): ContextMenuEntry[] => [
    ...others.map((other): ContextMenuEntry => ({ type: 'item', label: t('inventory.moveTo', { name: other.name }), onClick: () => moveStack(app, place, other.place, stack, other.name) })),
    ...(others.length > 0 ? [MENU_SEPARATOR] : []),
    { type: 'item', label: t('inventory.remove'), destructive: true, onClick: () => removeStack(app, place, stack) },
  ];

  return (
    <div className="atlas-inventory">
      <section aria-labelledby={`${id}-purse`}>
        <h3 id={`${id}-purse`} className="atlas-inventory__heading">{t('inventory.purse')}</h3>
        <InventoryPurse key={`${place.campaignId}/${place.key}`} purse={book.purse} disabled={disabled} onChange={(shown, typed) => changePurse(app, place, shown, typed)} />
      </section>
      {worn.length > 0 && (
        <section aria-labelledby={`${id}-worn`}>
          <h3 id={`${id}-worn`} className="atlas-inventory__heading">{t('inventory.worn')}</h3>
          <InventoryTable labelledBy={`${id}-worn`} disabled={disabled} addedBy={addedBy} actions={actions} rows={worn.map(({ slot, item }) => ({ slot, stack: { item, ids: [item.id] } }))} />
        </section>
      )}
      <section aria-labelledby={`${id}-carried`}>
        <h3 id={`${id}-carried`} className="atlas-inventory__heading">{t('inventory.carried')}</h3>
        {!disabled && (
          <AddItem
            app={app}
            onAdd={(draw) => {
              if (addToInventory(app, place, draw) === 0) showNotice(t('inventory.full'));
            }}
          />
        )}
        {carried.length === 0
          ? <p className="atlas-inventory__empty">{t('inventory.empty')}</p>
          : <InventoryTable labelledBy={`${id}-carried`} disabled={disabled} addedBy={addedBy} actions={actions} rows={carried.map((stack) => ({ stack }))} most={(stack) => mostOf(book, stack)} onQuantity={(stack, change) => changeQuantity(app, place, stack, change)} />}
      </section>
    </div>
  );
}
