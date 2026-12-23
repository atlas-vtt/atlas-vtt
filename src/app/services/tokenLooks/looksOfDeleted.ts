import type { App } from 'obsidian';
import { runUntracked } from '../../stores/history';
import { carriedLook } from '../../tokenLooks/resolveLook';
import type { TokenEntity } from '../../types';
import type { Asset, TokenAsset } from '../AssetService';
import { updateScenes } from '../collectionScenes';
import { isPersistedMapEnvelope } from '../MapPersistence';
import { findTokenPlacements } from '../tokenAssetPlacements';

type Placed = Pick<TokenEntity, 'assetId' | 'look' | 'showRing'>;

/** What a placed token of a deleted library token takes on: the look it showed. Null for a token of another. */
function keptLook(token: Placed, deleted: ReadonlyMap<string, TokenAsset>): ReturnType<typeof carriedLook> | null {
  const library = token.assetId === undefined ? undefined : deleted.get(token.assetId);
  if (!library) return null;
  const carried = carriedLook(token, library);
  return carried.look ? carried : null;
}

/** `content` with each placed token of a deleted library token given its look; null where none is. */
function withKeptLooks(content: string, deleted: ReadonlyMap<string, TokenAsset>): string | null {
  const raw: unknown = JSON.parse(content);
  const tokens = isPersistedMapEnvelope(raw) ? raw.state?.objects?.tokens as Record<string, Placed> | undefined : undefined;
  if (!tokens) return null;
  let changed = false;
  for (const [id, token] of Object.entries(tokens)) {
    const kept = keptLook(token, deleted);
    if (!kept) continue;
    tokens[id] = { ...token, ...kept };
    changed = true;
  }
  return changed ? JSON.stringify(raw, null, 2) : null;
}

/**
 * Before library tokens are deleted: their placed tokens that stay, since another token keeps their
 * art, take the look they showed onto themselves (`carriedLook`), or they would lose it with their
 * library token. Placed tokens of art that goes leave with it; tokens without a look show as they did.
 */
export async function keepLooksOfDeleted(app: App, asked: readonly Asset[], keptArt: ReadonlySet<string>): Promise<void> {
  const looked = asked.filter((asset): asset is TokenAsset => asset.type === 'token' && asset.look !== undefined && keptArt.has(asset.imagePath));
  if (looked.length === 0) return;
  const deleted = new Map(looked.map((token) => [token.id, token]));
  await updateScenes(app, await findTokenPlacements(app, looked.map(({ imagePath }) => imagePath)), {
    updateOpen: (view) => {
      const store = view.getStore();
      const entries = Object.values(store.getState().objects.tokens).flatMap((token) => {
        const changes = keptLook(token, deleted);
        return changes ? [{ id: token.id, changes }] : [];
      });
      if (entries.length > 0) runUntracked(store, () => store.getState().updateTokens(entries));
    },
    rewrite: (content) => withKeptLooks(content, deleted),
  });
}
