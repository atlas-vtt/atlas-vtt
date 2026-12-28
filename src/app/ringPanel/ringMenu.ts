import type { App } from 'obsidian';
import type { ContextMenuEntry } from '../react/components/context-menu/AtlasContextMenu';
import { MENU_SEPARATOR } from '../react/components/context-menu/AtlasContextMenu';
import { AssetService } from '../services/AssetService';
import { RingLibrary, type LibraryRing } from '../services/rings/RingLibrary';
import { openMapStores } from '../services/tokenRingSync';
import { t } from '../i18n';
import { confirmAction } from '../ui/confirmDialog';
import { promptForText } from '../ui/textInputDialog';
import { runInBackground } from '../utils/backgroundTask';
import { mapTokens } from '../tokens/offMap';
import { tagsFromText } from './ringPanelModel';
import type { TileRing } from './RingTiles';

export interface RingMenuActions {
  /** Makes the ring (null: none) the one new tokens wear. */
  useForNew: (ring: TileRing) => void;
  rename: (ring: LibraryRing) => void;
  adjustOpening: (ring: LibraryRing) => void;
}

/** How many tokens wear the ring by name: library tokens, and placed ones on the maps open now. */
export function tokensWearing(app: App, id: string): number {
  const library = AssetService.getInstance(app).loadedTokenAssets().filter((token) => token.look?.ring === id).length;
  const placed = openMapStores(app).reduce((count, store) =>
    count + Object.values(mapTokens(store.getState().objects)).filter((token) => token.look?.ring === id).length, 0);
  return library + placed;
}

/** Asks, saying how many tokens wear it, then puts the ring in the trash; they show the default ring then. */
export async function deleteRing(app: App, ring: LibraryRing): Promise<void> {
  const count = tokensWearing(app, ring.ring.id);
  const confirmed = await confirmAction({
    title: t('ringPanel.deleteTitle', { name: ring.ring.name }),
    message: [count > 0 ? t('ringPanel.deleteWorn', { count }) : t('ringPanel.deleteUnworn')],
    confirmLabel: t('common.delete'),
    destructive: true,
    icon: 'trash',
  });
  if (confirmed) await RingLibrary.forApp(app).remove(ring.ring.id);
}

async function editTags(app: App, ring: LibraryRing): Promise<void> {
  const text = await promptForText({ title: t('ringPanel.tagsTitle', { name: ring.ring.name }), confirmLabel: t('common.save'), initialValue: (ring.ring.tags ?? []).join(', '), placeholder: t('ringPanel.tagsPlaceholder'), allowEmpty: true });
  if (text === null) return;
  RingLibrary.forApp(app).update(ring.ring.id, { tags: tagsFromText(text) });
}

/** A ring's right-click: built-in rings and rings of a newer Atlas only offer "Use for new tokens". */
export function ringMenuEntries(app: App, ring: TileRing, actions: RingMenuActions): ContextMenuEntry[] {
  const entries: ContextMenuEntry[] = [{ type: 'item', label: t('ringPanel.useForNew'), icon: 'star', onClick: () => actions.useForNew(ring) }];
  if (!ring || ring.readOnly) return entries;
  return [
    ...entries,
    { type: 'item', label: t('ringPanel.rename'), icon: 'pencil', onClick: () => actions.rename(ring) },
    { type: 'item', label: t('ringPanel.tags'), icon: 'tags', onClick: () => runInBackground(editTags(app, ring), 'Editing a ring\'s tags') },
    { type: 'item', label: t('ringPanel.adjustOpening'), icon: 'circle-dashed', onClick: () => actions.adjustOpening(ring) },
    MENU_SEPARATOR,
    { type: 'item', label: t('common.delete'), icon: 'trash', destructive: true, onClick: () => runInBackground(deleteRing(app, ring), 'Deleting a ring') },
  ];
}
