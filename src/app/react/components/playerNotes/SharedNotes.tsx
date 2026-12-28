import React, { useCallback, useId, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import type { App } from 'obsidian';
import { onInventoryChange, onOwnersChange } from '../../../campaigns/inventory/campaignInventories';
import { ownersOfNote, type InventoryOwner } from '../../../campaigns/inventory/inventoryOwners';
import { CampaignPlayers } from '../../../campaigns/players/CampaignPlayers';
import { sharedWithGm } from '../../../campaigns/playerNotes/sharedWithGm';
import type { CharacterNoteTab, CharacterNoteTabProps } from '../../../characters/noteTabs/characterNoteTabs';
import { t } from '../../../i18n';
import { Select } from '../../../packages/components/primitives/Select';
import { SharedNotesList } from './SharedNotesList';
import './shared-notes.scss';

/** What `read` answers, the same object while it reads the same. */
function useRead<T>(subscribe: (listener: () => void) => () => void, read: () => T): T {
  const held = useRef<{ readonly text: string; readonly value: T } | null>(null);
  const snapshot = (): T => {
    const value = read();
    const text = JSON.stringify(value);
    if (held.current?.text !== text) held.current = { text, value };
    return held.current.value;
  };
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/** Calls `listener` whenever what a player shares may read otherwise: their books, or the names of the others who read it. */
function onSharedChange(app: App, campaignId: string, listener: () => void): () => void {
  const stops = [onInventoryChange(app, campaignId, listener), CampaignPlayers.forApp(app)?.onChange(listener)];
  return () => {
    for (const stop of stops) stop?.();
  };
}

/** The notes and pins one player shares, to read. */
function OwnersNotes({ app, owner }: { readonly app: App; readonly owner: InventoryOwner }): React.JSX.Element {
  const subscribe = useCallback((listener: () => void) => onSharedChange(app, owner.campaignId, listener), [app, owner.campaignId]);
  const shared = useRead(subscribe, () => sharedWithGm(app, owner));
  if (shared.length === 0) return <p className="atlas-shared-notes__none">{t('playerNotes.none', { name: owner.playerName })}</p>;
  return <SharedNotesList shared={shared} />;
}

const keyOf = (owner: InventoryOwner): string => `${owner.campaignId}/${owner.playerId}`;

/** What the player of this character shares with their GM. A character several players or campaigns have shows one of them at a time. */
function CharacterSharedNotes({ app, notePath, rowEnd }: CharacterNoteTabProps): React.JSX.Element | null {
  const subscribe = useCallback((listener: () => void) => onOwnersChange(app, listener), [app]);
  // Once for each player and campaign: one with two tokens of this note shares the same with both.
  const owners = useRead(subscribe, () => [...new Map(ownersOfNote(app, notePath).map((owner) => [keyOf(owner), owner])).values()]);
  const [chosen, setChosen] = useState<string | null>(null);
  const labelId = useId();
  const owner = owners.find((candidate) => keyOf(candidate) === chosen) ?? owners[0];
  if (owner === undefined) return null;
  const several = new Set(owners.map(({ campaignId }) => campaignId)).size > 1;
  return (
    <>
      {owners.length > 1 && rowEnd !== null && createPortal(
        <div className="atlas-shared-notes-whose">
          <span id={labelId} hidden>{t('playerNotes.whose')}</span>
          <Select labelledBy={labelId} value={keyOf(owner)} onChange={setChosen} options={owners.map((candidate) => ({ value: keyOf(candidate), label: several ? candidate.campaignName : candidate.playerName, detail: several ? candidate.playerName : candidate.campaignName }))} />
        </div>,
        rowEnd,
      )}
      <OwnersNotes key={keyOf(owner)} app={app} owner={owner} />
    </>
  );
}

/** The tab beside a player character's note with what their player shares. */
export const SHARED_NOTES_TAB: CharacterNoteTab = {
  id: 'shared-notes',
  order: 20,
  label: () => t('playerNotes.tab'),
  shows: (app, notePath) => ownersOfNote(app, notePath).length > 0,
  onChange: onOwnersChange,
  Panel: CharacterSharedNotes,
};
