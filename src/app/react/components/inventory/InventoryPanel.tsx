import React, { useId } from 'react';
import type { App } from 'obsidian';
import { addToInventory, canEditInventories, type InventoryPlace } from '../../../campaigns/inventory/campaignInventories';
import { CampaignPlayers } from '../../../campaigns/players/CampaignPlayers';
import { roomIn } from '../../../online/gm/book/bookHoldings';
import { PARTY_BOOK } from '../../../online/gm/book/partyMoves';
import { showNotice } from '../../../ui/notice';
import { t } from '../../../i18n';
import { AddItem } from './AddItem';
import { InventoryList } from './InventoryList';
import { InventoryPurse } from './InventoryPurse';
import { SectionHeading } from './SectionHeading';
import { SlotRack } from './SlotRack';
import { changePurse, changeQuantity, equipStack, moveStack, mostOf, removeStack } from './inventoryEdits';
import { addedText, inventoryRows, orderedRows, wornSlots, type HeldStack } from './inventoryRows';
import { useInventory } from './useInventory';
import './inventory.scss';

/** An inventory of a campaign. */
export interface CampaignInventory {
  readonly place: InventoryPlace;
  readonly name: string;
  /** The collections whose tables its items are added from: its character's, or those of all the party's characters. */
  readonly collections: readonly string[];
}

interface InventoryPanelProps {
  readonly app: App;
  readonly inventory: CampaignInventory;
  /** Where an item of this inventory can go instead, the likeliest first. */
  readonly others: readonly CampaignInventory[];
}

/**
 * One inventory as the GM keeps it, as the players' page has it: the purse, the character's slots (the
 * party has none), and every item. Everything is changed where it stands, with a table running or without.
 */
export function InventoryPanel({ app, inventory: { place, collections }, others }: InventoryPanelProps): React.JSX.Element {
  const book = useInventory(app, place);
  const id = useId();
  const disabled = !canEditInventories(app, place.campaignId);
  const rows = inventoryRows(book);
  const slots = place.key === PARTY_BOOK ? null : wornSlots(book);
  const onEquip = (stack: HeldStack, slot: string | null): string | null => equipStack(app, place, stack, slot);

  return (
    <div className="atlas-inventory">
      <div className="atlas-inventory__page">
        <div className="atlas-inventory__side">
          <section aria-labelledby={`${id}-purse`}>
            <InventoryPurse headingId={`${id}-purse`} key={`${place.campaignId}/${place.key}`} purse={book.purse} disabled={disabled} onChange={(shown, typed) => changePurse(app, place, shown, typed)} />
          </section>
          {slots !== null && (
            <section aria-labelledby={`${id}-worn`}>
              <SectionHeading id={`${id}-worn`}>{t('inventory.worn')}</SectionHeading>
              <SlotRack slots={slots} carried={orderedRows(rows, 'name').flatMap(({ stack, slot }) => (slot === null ? [stack] : []))} disabled={disabled} onEquip={onEquip} />
            </section>
          )}
        </div>
        <section className="atlas-inventory__items" aria-labelledby={`${id}-items`}>
          <InventoryList
            rows={rows}
            headingId={`${id}-items`}
            disabled={disabled}
            addedBy={(stack) => addedText(book, stack, CampaignPlayers.forApp(app)?.of(place.campaignId).players ?? [])}
            most={(stack) => mostOf(book, stack)}
            onQuantity={(stack, change) => changeQuantity(app, place, stack, change)}
            wear={slots === null ? undefined : { slots, onEquip }}
            destinations={others.map((other) => ({ name: other.name, party: other.place.key === PARTY_BOOK, onMove: (stack, count) => moveStack(app, place, other.place, stack, other.name, count) }))}
            onRemove={(stack) => removeStack(app, place, stack)}
            add={(showAll) => !disabled && (
              <AddItem
                app={app}
                collections={collections}
                room={roomIn(book)}
                onAdd={(draw, count) => {
                  if (addToInventory(app, place, draw, count) === 0) showNotice(t('inventory.full'));
                  else showAll();
                }}
              />
            )}
          />
        </section>
      </div>
    </div>
  );
}
