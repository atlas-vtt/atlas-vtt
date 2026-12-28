import type { StoreApi } from 'zustand';
import type { ContextMenuEntry } from '../../root/ContextMenuContext';
import type { ViewAtlasState } from '../../../storeFactory';
import { levelObjects } from '../../../levels/levelObjects';
import { tokenLabel } from '../../../online/gm/atlasView';
import { mayFollow } from '../../../tokens/followers';
import { mapTokens } from '../../../tokens/offMap';
import { MENU_SEPARATOR } from './AtlasContextMenu';
import { t } from '../../../i18n';

/** The most tokens offered to follow: the nearest ones. */
const MAX_LEADERS = 10;

/**
 * "Follow ▸" for the tokens `tokenIds` (the selection, or the token clicked): the tokens nearest to
 * `tokenId` on its level, the one it follows ticked, and Nobody, which lets it go. A token that
 * follows comes along behind when that one is moved. One undo step. None while there is no other token
 * to follow and none to let go of.
 */
export function tokenFollowSubmenu(store: Pick<StoreApi<ViewAtlasState>, 'getState'>, tokenId: string, tokenIds: readonly string[]): ContextMenuEntry | null {
  const tokens = mapTokens(levelObjects(store.getState()));
  const token = tokens[tokenId];
  if (token === undefined) return null;
  const following = token.follows !== undefined && tokens[token.follows] !== undefined ? token.follows : undefined;
  const away = (id: string): number => (id === following ? -1 : Math.hypot(tokens[id]!.x - token.x, tokens[id]!.y - token.y));
  const leaders = Object.keys(tokens).filter((id) => !tokenIds.includes(id) && tokenIds.some((follower) => mayFollow(tokens, follower, id)))
    .sort((a, b) => away(a) - away(b)).slice(0, MAX_LEADERS);
  const free = tokenIds.every((id) => tokens[id]?.follows === undefined);
  if (leaders.length === 0 && free) return null;
  // The number on its badge tells one goblin from the next; a name of its own needs none.
  const namesakes = (id: string): boolean => leaders.some((other) => other !== id && tokenLabel(tokens[other]!) === tokenLabel(tokens[id]!));
  const follow = (leader: string | undefined): void => {
    const now = mapTokens(levelObjects(store.getState()));
    store.getState().updateTokens(tokenIds.filter((id) => leader === undefined || mayFollow(now, id, leader)).map((id) => ({ id, changes: { follows: leader } })));
  };
  return {
    type: 'submenu', label: t('token.follow'), icon: 'footprints',
    children: [
      ...leaders.map((id): ContextMenuEntry => {
        const leader = tokens[id]!;
        return { type: 'item', label: tokenLabel(leader), checked: id === following, ...(leader.instanceNumber !== undefined && namesakes(id) && { detail: `${leader.instanceNumber}` }), onClick: () => follow(id) };
      }),
      ...(leaders.length > 0 ? [MENU_SEPARATOR] : []),
      { type: 'item', label: t('token.followNobody'), disabled: free, onClick: () => follow(undefined) },
    ],
  };
}
