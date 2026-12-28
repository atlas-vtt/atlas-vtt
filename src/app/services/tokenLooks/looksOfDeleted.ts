import type { App } from 'obsidian';
import { runUntracked } from '../../stores/history';
import { carriedLook, lookLibraryOf } from '../../tokenLooks/resolveLook';
import type { TokenEntity } from '../../types';
import type { Asset, TokenAsset } from '../AssetService';
import { openMapViews, updateScenes } from '../collectionScenes';
import { isPersistedMapEnvelope } from '../MapPersistence';
import { findTokenPlacements } from '../tokenAssetPlacements';

type Placed = Pick<TokenEntity, 'assetId' | 'imagePath' | 'look' | 'showRing'>;

/** What a placed token takes on; null for one that shows the same as before without it. */
type KeptLook = (token: Placed) => Partial<Placed> | null;

/**
 * What the placed tokens of the deleted library tokens take on to show what they showed, worked out from
 * the index as it was before the delete: the look they showed (`carriedLook`), and, on a token placed
 * before tokens named theirs, the deleted one's id, or it would follow the next token showing its art,
 * another variant, by it. A token that named a library token that is gone follows none (`lookLibraryOf`).
 */
function keptLookOf(index: readonly Asset[], deleted: ReadonlySet<string>): KeptLook {
  const tokens = index.filter((asset): asset is TokenAsset => asset.type === 'token');
  const byId = new Map(tokens.map((token) => [token.id, token]));
  const byArt = new Map<string, TokenAsset>();
  for (const token of tokens) if (!byArt.has(token.imagePath)) byArt.set(token.imagePath, token);
  return (token) => {
    const library = lookLibraryOf(token, (id) => byId.get(id), (art) => byArt.get(art));
    if (!library || !deleted.has(library.id)) return null;
    const kept: Partial<Placed> = { ...carriedLook(token, library), ...(token.assetId === undefined && { assetId: library.id }) };
    const changed = Object.entries(kept).filter(([key, value]) => JSON.stringify(token[key as keyof Placed]) !== JSON.stringify(value));
    return changed.length > 0 ? Object.fromEntries(changed) : null;
  };
}

/** `content` with each placed token of a deleted library token given what it keeps; null where none changes. */
function withKeptLooks(content: string, keptLook: KeptLook): string | null {
  const raw: unknown = JSON.parse(content);
  const tokens = isPersistedMapEnvelope(raw) ? raw.state?.objects?.tokens as Record<string, Placed> | undefined : undefined;
  if (!tokens) return null;
  let changed = false;
  for (const [id, token] of Object.entries(tokens)) {
    const kept = keptLook(token);
    if (!kept) continue;
    tokens[id] = { ...token, ...kept };
    changed = true;
  }
  return changed ? JSON.stringify(raw, null, 2) : null;
}

/**
 * Once library tokens are deleted, their placed tokens that stay, since another token keeps their art,
 * take on what they need to show what they showed before (`keptLookOf`). `index` is the index as it
 * was before the delete; placed tokens of art that goes leave with it.
 */
export async function keepLooksOfDeleted(app: App, index: readonly Asset[], { asked, keptArt }: { asked: readonly Asset[]; keptArt: ReadonlySet<string> }): Promise<void> {
  const deleted = asked.filter((asset): asset is TokenAsset => asset.type === 'token' && keptArt.has(asset.imagePath));
  if (deleted.length === 0) return;
  const keptLook = keptLookOf(index, new Set(deleted.map(({ id }) => id)));
  await updateScenes(app, await findTokenPlacements(app, [...new Set(deleted.map(({ imagePath }) => imagePath))]), {
    updateOpen: (view) => {
      const store = view.getStore();
      const entries = Object.values(store.getState().objects.tokens).flatMap((token) => {
        const changes = keptLook(token);
        return changes ? [{ id: token.id, changes }] : [];
      });
      if (entries.length > 0) runUntracked(store, () => store.getState().updateTokens(entries));
    },
    rewrite: (content) => withKeptLooks(content, keptLook),
  });
  // An undo of a step taken before brings no placement back without what it keeps.
  for (const view of openMapViews(app)) {
    try {
      view.changeTokensInHistory(keptLook);
    } catch (error) {
      console.error(`[looksOfDeleted] Could not keep the looks in the history of ${view.file?.path ?? 'a view'}:`, error);
    }
  }
}
