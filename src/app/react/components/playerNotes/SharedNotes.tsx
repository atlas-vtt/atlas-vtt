import React, { useCallback, useId, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import type { App } from 'obsidian';
import { onInventoryChange, onOwnersChange } from '../../../campaigns/inventory/campaignInventories';
import { ownersOfNote, type InventoryOwner } from '../../../campaigns/inventory/inventoryOwners';
import { CampaignPlayers } from '../../../campaigns/players/CampaignPlayers';
import type { SharedText } from '../../../campaigns/playerNotes/sharedTexts';
import { sharedWithGm } from '../../../campaigns/playerNotes/sharedWithGm';
import type { CharacterNoteTab, CharacterNoteTabProps } from '../../../characters/noteTabs/characterNoteTabs';
import { formatList, getLocale, t } from '../../../i18n';
import { plainPost } from '../../../online/tableLog/postText';
import { Select } from '../../../packages/components/primitives/Select';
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

const nameOf = (entry: SharedText): string => {
  if (entry.title !== '') return entry.title;
  return entry.quest ?? (entry.pin === undefined ? t('playerNotes.untitled') : t(`playerNotes.pin.${entry.pin}`));
};

/** A link of the player's names their own notes and quests: its words are all it is here. */
const WIKI_LINK = /\[\[([^[\]|\n]+)(?:\|([^[\]\n]+))?\]\]/g;
const plainWords = (body: string): string => plainPost(body).replace(WIKI_LINK, (_link, name: string, shown?: string) => shown ?? name);

/** Under a shared text's title: what it is, who else reads it, and when it was written. */
function metaOf(entry: SharedText): string {
  const date = entry.at === undefined ? [] : [new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium' }).format(entry.at)];
  const kind = entry.pin === undefined ? [] : [t('playerNotes.pin', { kind: t(`playerNotes.pin.${entry.pin}`) })];
  const quest = entry.quest === undefined || entry.title === '' ? [] : [entry.quest];
  const { readers } = entry;
  const who = readers === 'all' ? t('playerNotes.everyone') : readers.length === 0 ? t('playerNotes.you') : formatList([t('playerNotes.youAmong'), ...readers]);
  return [...kind, ...quest, who, ...date].join(' · ');
}

/** Calls `listener` whenever what a player shares may read otherwise: their books, or the names of the others who read it. */
function onSharedChange(app: App, campaignId: string, listener: () => void): () => void {
  const stops = [onInventoryChange(app, campaignId, listener), CampaignPlayers.forApp(app)?.onChange(listener)];
  return () => {
    for (const stop of stops) stop?.();
  };
}

/** The notes and pins one player shares, to read. A player's words are shown as plain lines: a link, an embed or HTML in them does nothing in this vault. */
function OwnersNotes({ app, owner }: { readonly app: App; readonly owner: InventoryOwner }): React.JSX.Element {
  const subscribe = useCallback((listener: () => void) => onSharedChange(app, owner.campaignId, listener), [app, owner.campaignId]);
  const shared = useRead(subscribe, () => sharedWithGm(app, owner));
  if (shared.length === 0) return <p className="atlas-shared-notes__none">{t('playerNotes.none', { name: owner.playerName })}</p>;
  return (
    <div className="atlas-shared-notes">
      {shared.map((entry) => (
        <article key={`${entry.pin === undefined ? 'note' : 'pin'}:${entry.id}`} className="atlas-shared-notes__note">
          <h3 className="atlas-shared-notes__title">{nameOf(entry)}</h3>
          <p className="atlas-shared-notes__meta">{metaOf(entry)}</p>
          {entry.body !== '' && <div className="atlas-shared-notes__text">{plainWords(entry.body)}</div>}
        </article>
      ))}
    </div>
  );
}

const keyOf = (owner: InventoryOwner): string => `${owner.campaignId}/${owner.playerId}`;

/** What the player of this character shares with their GM. A character several players or campaigns have shows one of them at a time. */
function CharacterSharedNotes({ app, notePath, rowEnd }: CharacterNoteTabProps): React.JSX.Element | null {
  const subscribe = useCallback((listener: () => void) => onOwnersChange(app, listener), [app]);
  const owners = useRead(subscribe, () => ownersOfNote(app, notePath));
  const [chosen, setChosen] = useState<string | null>(null);
  const labelId = useId();
  const owner = owners.find((candidate) => keyOf(candidate) === chosen) ?? owners[0];
  if (owner === undefined) return null;
  return (
    <>
      {owners.length > 1 && rowEnd !== null && createPortal(
        <div className="atlas-shared-notes-whose">
          <span id={labelId} hidden>{t('playerNotes.whose')}</span>
          <Select labelledBy={labelId} value={keyOf(owner)} onChange={setChosen} options={owners.map((candidate) => ({ value: keyOf(candidate), label: candidate.playerName, detail: candidate.campaignName }))} />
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
