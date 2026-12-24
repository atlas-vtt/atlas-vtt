import React, { useId, useState } from 'react';
import type { App } from 'obsidian';
import { PARTY_BOOK } from '../../../online/gm/book/partyMoves';
import { Select } from '../../../packages/components/primitives/Select';
import { t } from '../../../i18n';
import { useCampaignInventories } from '../inventory/CharacterInventory';
import { InventoryPanel } from '../inventory/InventoryPanel';

/** What the campaign's party owns, and each of its players' characters, one at a time; nothing for a campaign without players. */
export function CampaignInventories({ app, campaignId }: { app: App; campaignId: string }): React.JSX.Element | null {
  const inventories = useCampaignInventories(app, campaignId);
  const [chosen, setChosen] = useState(PARTY_BOOK);
  const headingId = useId();
  const labelId = useId();
  const shown = inventories.find(({ place }) => place.key === chosen) ?? inventories[0];
  if (shown === undefined) return null;
  return (
    <section className="campaign-inventories" aria-labelledby={headingId}>
      <div className="campaign-inventories__heading">
        <h2 id={headingId} className="panel-heading">{t('inventory.tab')}</h2>
        {inventories.length === 1 ? <span className="campaign-inventories__only">{shown.name}</span> : (
          <div className="campaign-inventories__whose">
            <span id={labelId} hidden>{t('inventory.whose')}</span>
            <Select labelledBy={labelId} value={shown.place.key} onChange={setChosen} options={inventories.map(({ place, name }) => ({ value: place.key, label: name }))} />
          </div>
        )}
      </div>
      <div className="dashboard-panel campaign-inventories__panel">
        <InventoryPanel key={shown.place.key} app={app} place={shown.place} others={inventories.filter((other) => other !== shown)} />
      </div>
    </section>
  );
}
