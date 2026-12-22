import type { StoreApi } from 'zustand';
import type { ContextMenuEntry } from '../../root/ContextMenuContext';
import type { ViewAtlasState } from '../../../storeFactory';
import type { SceneStore } from '../../../online/gm/atlasView';
import { tokenOwners } from '../../../online/gm/tokenOwners';
import { MENU_SEPARATOR } from './AtlasContextMenu';
import { t } from '../../../i18n';

/**
 * "Assign to player ▸" for the tokens `tokenIds` (the selection, or the token clicked), an NPC or a
 * pet as well as a character: the players of the running table's campaign, ticked where one has them
 * all, and a row that takes them back. None while no table runs or its campaign has no players.
 */
export function tokenPlayerSubmenu(store: StoreApi<ViewAtlasState>, tokenIds: readonly string[]): ContextMenuEntry | null {
  const owners = tokenOwners();
  const players = owners?.players() ?? [];
  if (owners === null || players.length === 0) return null;
  const scene = store as unknown as SceneStore;
  const given = tokenIds.map((id) => owners.ownerOf(scene, id));
  return {
    type: 'submenu', label: t('token.assignToPlayer'), icon: 'user-plus',
    children: [
      ...players.map((player): ContextMenuEntry => ({
        type: 'item', label: player.name, checked: given.every((owner) => owner === player.id),
        ...(!player.online && { detail: t('token.playerAway') }),
        onClick: () => owners.give(scene, tokenIds, player.id),
      })),
      MENU_SEPARATOR,
      { type: 'item', label: t('online.release'), icon: 'undo-2', disabled: given.every((owner) => owner === undefined), onClick: () => owners.give(scene, tokenIds, null) },
    ],
  };
}
