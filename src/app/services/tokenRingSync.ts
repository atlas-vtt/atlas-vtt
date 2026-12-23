/**
 * A library token's ring, changed from outside a map (the statblock's token panel, the ring panel). Its
 * placed tokens follow their library token's look without a write (`TokenLookResolver`); only the ring
 * switch older versions read is a copy, so where the ring goes on or off, every placed token drawn with
 * its art takes the switch: on an open map untracked (an edit made beside a note is no undo step of a
 * map), and in the map files no view holds.
 */

import type { App } from 'obsidian';
import { ATLAS_VIEW_TYPE } from '../atlasViewType';
import { tokenFromFile, tokenToFile } from '../resources/resourceFileFormat';
import { runUntracked } from '../stores/history';
import type { ViewAtlasStore } from '../storeFactory';
import type { TokenUpdates } from '../types/viewState';
import { AssetService, type TokenAsset } from './AssetService';
import { isPersistedMapEnvelope } from './MapPersistence';
import { REFRESH_ASSETS } from './assetEvents';
import type { TokenLook } from '../tokenLooks/lookTypes';

interface StoredRing {
  imagePath?: string;
  showRing?: boolean;
}

/** The game master's map stores of the open views; a player view mirrors one of them. */
export function openMapStores(app: App): ViewAtlasStore[] {
  return app.workspace.getLeavesOfType(ATLAS_VIEW_TYPE).flatMap((leaf) => {
    const store = (leaf.view as unknown as { getStore?: () => ViewAtlasStore }).getStore?.();
    return store && !store.getState().isPlayerView ? [store] : [];
  });
}

/** The map file with every token of `imagePath` given the ring; null when none of them changes. */
export function mapWithRing(content: string, imagePath: string, showRing: boolean): string | null {
  const data: unknown = JSON.parse(content);
  if (!isPersistedMapEnvelope(data)) return null;
  const tokens = data.state?.objects?.tokens as Record<string, StoredRing> | undefined;
  if (!tokens) return null;
  let changed = false;
  for (const [id, stored] of Object.entries(tokens)) {
    if (stored.imagePath !== imagePath || (stored.showRing !== false) === showRing) continue;
    tokens[id] = tokenToFile({ ...tokenFromFile(stored), showRing });
    changed = true;
  }
  return changed ? JSON.stringify(data, null, 2) : null;
}

type RingedToken = Pick<TokenAsset, 'id' | 'imagePath'> & Partial<Pick<TokenAsset, 'look' | 'showRing'>>;

/** The token's look with `ring` (`null` none, undefined the default ring); undefined where it holds nothing then. */
function lookWithRing(look: TokenLook | undefined, ring: string | null | undefined): TokenLook | undefined {
  const { ring: _before, ...rest } = look ?? {};
  const next: TokenLook = ring === undefined ? rest : { ...rest, ring };
  return Object.keys(next).length > 0 ? next : undefined;
}

/**
 * Gives the library token `look` (undefined: none) and `showRing`, the ring switch older versions read,
 * which the caller keeps true to the look. Where the switch flips, every placed token drawn with the
 * token's art takes it too.
 */
export async function setLibraryTokenLook(app: App, asset: RingedToken, look: TokenLook | undefined, showRing: boolean): Promise<void> {
  const assets = AssetService.getInstance(app);
  const stored = await assets.getAssetById(asset.id);
  const before = stored?.type === 'token' ? stored : asset;
  await assets.updateAsset(asset.id, { ...(look !== before.look && { look }), showRing });
  if ((before.showRing !== false) !== showRing) await setPlacedRingSwitch(app, before.imagePath, showRing);
  app.workspace.trigger(REFRESH_ASSETS);
}

/**
 * Gives the library token the ring `ring`: a ring's id, `null` for none, undefined for the default ring.
 * A token without a look keeps having none where only the switch changes.
 */
export async function setLibraryTokenRing(app: App, asset: RingedToken, ring: string | null | undefined): Promise<void> {
  const stored = await AssetService.getInstance(app).getAssetById(asset.id);
  const before = stored?.type === 'token' ? stored : asset;
  if (before.look === undefined && typeof ring !== 'string') {
    await setLibraryTokenSwitch(app, before, ring !== null);
    return;
  }
  await setLibraryTokenLook(app, before, lookWithRing(before.look, ring), ring !== null);
}

/** Only the switch: a token without a look turned on or off. */
async function setLibraryTokenSwitch(app: App, asset: RingedToken, showRing: boolean): Promise<void> {
  await AssetService.getInstance(app).updateAsset(asset.id, { showRing });
  if ((asset.showRing !== false) !== showRing) await setPlacedRingSwitch(app, asset.imagePath, showRing);
  app.workspace.trigger(REFRESH_ASSETS);
}

/** Turns the library token's ring on (the one it names, else the default ring) or off. */
export function setTokenRing(app: App, asset: RingedToken, showRing: boolean): Promise<void> {
  return setLibraryTokenRing(app, asset, showRing ? asset.look?.ring || undefined : null);
}

/** Gives every token placed with the art the ring switch, on open maps and in map files. */
async function setPlacedRingSwitch(app: App, imagePath: string, showRing: boolean): Promise<void> {
  const open = new Set<string>();
  for (const store of openMapStores(app)) {
    const state = store.getState();
    if (state.mapPath) open.add(state.mapPath);
    const entries = Object.values(state.objects.tokens)
      .filter((token) => token.imagePath === imagePath && (token.showRing !== false) !== showRing)
      .map((token): { id: string; changes: TokenUpdates } => ({ id: token.id, changes: { showRing } }));
    if (entries.length) runUntracked(store, () => state.updateTokens(entries));
  }

  for (const file of app.vault.getFiles()) {
    if (file.extension !== 'atlasmap' || open.has(file.path)) continue;
    try {
      if (mapWithRing(await app.vault.read(file), imagePath, showRing) === null) continue;
      await app.vault.process(file, (latest) => mapWithRing(latest, imagePath, showRing) ?? latest);
    } catch (error) {
      console.error(`[Atlas] Could not set the token ring in ${file.path}:`, error);
    }
  }
}
