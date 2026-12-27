import React, { useCallback, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import type { App } from 'obsidian';
import { onOwnersChange } from '../../../campaigns/inventory/campaignInventories';
import { campaignsWithPlayers, ownersOfNote, type InventoryOwner } from '../../../campaigns/inventory/inventoryOwners';
import type { CharacterNoteTab, CharacterNoteTabProps } from '../../../characters/noteTabs/characterNoteTabs';
import { PARTY_BOOK } from '../../../online/gm/book/partyMoves';
import { SegmentedControl } from '../../../packages/components/primitives/SegmentedControl';
import { Select } from '../../../packages/components/primitives/Select';
import { t } from '../../../i18n';
import { InventoryPanel, type CampaignInventory } from './InventoryPanel';

const keyOf = (owner: InventoryOwner): string => `${owner.campaignId}/${owner.characterId}`;

/** What `read` answers, followed as campaigns, their players and the library's tokens change. */
function useOwners<T>(app: App, read: () => T): T {
  const held = useRef<{ readonly text: string; readonly value: T } | null>(null);
  const subscribe = useCallback((listener: () => void) => onOwnersChange(app, listener), [app]);
  const snapshot = (): T => {
    const value = read();
    const text = JSON.stringify(value);
    if (held.current?.text !== text) held.current = { text, value };
    return held.current.value;
  };
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/** Every inventory of a campaign: the party's, then its players' characters'; none in a campaign without players. */
export function useCampaignInventories(app: App, campaignId: string): CampaignInventory[] {
  const campaign = useOwners(app, () => campaignsWithPlayers(app).find(({ id }) => id === campaignId) ?? null);
  return useMemo(() => campaign === null ? [] : [
    { place: { campaignId, key: PARTY_BOOK }, name: t('inventory.party'), collections: [...new Set(campaign.owners.map(({ collection }) => collection))] },
    ...campaign.owners.map((owner) => ({ place: { campaignId, key: owner.characterId }, name: owner.characterName, collections: [owner.collection] })),
  ], [campaign, campaignId]);
}

/**
 * The inventory beside a player character's note: the character's own, or its party's. A character
 * played in several campaigns owns something else in each; the one played last shows first.
 */
function CharacterInventory({ app, notePath, rowEnd }: CharacterNoteTabProps): React.JSX.Element | null {
  const owners = useOwners(app, () => ownersOfNote(app, notePath));
  const [chosen, setChosen] = useState<string | null>(null);
  const [whose, setWhose] = useState<'own' | 'party'>('own');
  const selectId = useId();
  const owner = owners.find((candidate) => keyOf(candidate) === chosen) ?? owners[0];
  // From the party things go to this character first, then to the others.
  const isOwn = ({ place: { key } }: CampaignInventory): boolean => key === owner?.characterId;
  const inventories = useCampaignInventories(app, owner?.campaignId ?? '');
  const inventory = whose === 'party' ? inventories[0] : inventories.find(isOwn);
  const others = inventories.filter((other) => other !== inventory).sort((a, b) => Number(isOwn(b)) - Number(isOwn(a)));
  if (owner === undefined || inventory === undefined) return null;
  const several = new Set(owners.map(({ campaignId }) => campaignId)).size > 1;
  const choice = (
    <div className="atlas-inventory-whose">
      {owners.length > 1 && (
        <div className="atlas-inventory-whose__campaign">
          <span id={selectId} hidden>{t('inventory.campaign')}</span>
          <Select
            labelledBy={selectId} value={keyOf(owner)} onChange={setChosen}
            options={owners.map((candidate) => ({ value: keyOf(candidate), label: several ? candidate.campaignName : candidate.characterName, detail: several ? candidate.characterName : candidate.playerName }))}
          />
        </div>
      )}
      <SegmentedControl
        value={whose} onChange={setWhose} ariaLabel={t('inventory.whose')} className="atlas-inventory-whose__choice"
        options={[{ value: 'own', label: t('inventory.player') }, { value: 'party', label: t('inventory.party') }]}
      />
    </div>
  );
  return (
    <>
      {rowEnd !== null && createPortal(choice, rowEnd)}
      <InventoryPanel key={`${owner.campaignId}/${inventory.place.key}`} app={app} inventory={inventory} others={others} />
    </>
  );
}

/** The Inventory tab beside the notes of the characters a campaign's players own. */
export const INVENTORY_NOTE_TAB: CharacterNoteTab = {
  id: 'inventory',
  order: 10,
  label: () => t('inventory.tab'),
  shows: (app, notePath) => ownersOfNote(app, notePath).length > 0,
  onChange: onOwnersChange,
  Panel: CharacterInventory,
};
