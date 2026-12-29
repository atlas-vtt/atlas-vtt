/**
 * A library token's ring, changed from outside a map (the statblock's token panel, the ring panel). Its
 * placed tokens follow their library token's look without a write (`TokenLookResolver`); only the ring
 * switch older versions read is a copy, so where the ring goes on or off, every placed token that follows
 * the library token and wears no ring of its own takes the switch: on an open map untracked (an edit made
 * beside a note is no undo step of a map), and in the map files no view holds.
 */

import type { App } from 'obsidian';
import { processKept } from '../plugin/cutWrites';
import { ATLAS_VIEW_TYPE } from '../atlasViewType';
import { tokenFromFile, tokenToFile } from '../resources/resourceFileFormat';
import { runUntracked } from '../stores/history';
import type { ViewAtlasStore } from '../storeFactory';
import type { AtlasView } from '../atlas-view';
import type { TokenEntity } from '../types';
import { AssetService, type TokenAsset } from './AssetService';
import { isPersistedMapEnvelope } from './MapPersistence';
import { REFRESH_ASSETS } from './assetEvents';
import type { TokenLook } from '../tokenLooks/lookTypes';
import { lookLibraryOf } from '../tokenLooks/resolveLook';

/** What of a placed token, open or stored, tells whether it takes its library token's ring switch. */
export interface PlacedRing {
  assetId?: string | undefined;
  imagePath?: string;
  look?: TokenLook | undefined;
  showRing?: boolean | undefined;
}

/** An open view of the game master's: its store, and the histories it keeps (`AtlasView`). */
interface OpenMap {
  getStore(): ViewAtlasStore;
  changeTokensInHistory?: AtlasView['changeTokensInHistory'];
}

/** The game master's open views; a player view mirrors one of them. */
function openMaps(app: App): OpenMap[] {
  return app.workspace.getLeavesOfType(ATLAS_VIEW_TYPE).flatMap((leaf) => {
    const view = leaf.view as unknown as Partial<OpenMap>;
    return view.getStore && !view.getStore().getState().isPlayerView ? [view as OpenMap] : [];
  });
}

/** The game master's map stores of the open views. */
export const openMapStores = (app: App): ViewAtlasStore[] => openMaps(app).map((view) => view.getStore());

/** The map file with every token `switchOf` matches given its ring switch; null when none of them changes. */
export function mapWithRings(content: string, switchOf: (token: PlacedRing) => boolean | null): string | null {
  const data: unknown = JSON.parse(content);
  if (!isPersistedMapEnvelope(data)) return null;
  const tokens = data.state?.objects?.tokens as Record<string, PlacedRing> | undefined;
  if (!tokens) return null;
  let changed = false;
  for (const [id, stored] of Object.entries(tokens)) {
    const showRing = switchOf(stored);
    if (showRing === null || (stored.showRing !== false) === showRing) continue;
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
 * which the caller keeps true to the look. Where the switch flips, every placed token that
 * follows the token and wears no ring of its own takes it too.
 */
export async function setLibraryTokenLook(app: App, asset: RingedToken, look: TokenLook | undefined, showRing: boolean): Promise<void> {
  const assets = AssetService.getInstance(app);
  const stored = await assets.getAssetById(asset.id);
  const before = stored?.type === 'token' ? stored : asset;
  await assets.updateAsset(asset.id, { ...(look !== before.look && { look }), showRing });
  if ((before.showRing !== false) !== showRing) await syncPlacedRingSwitches(app, assets, [{ id: asset.id, showRing }]);
  app.workspace.trigger(REFRESH_ASSETS);
}

/** A library token whose ring switch flipped and must reach its placed copies. */
export interface TokenRingSwitch {
  readonly id: string;
  readonly showRing: boolean;
}

/** Gives every placed copy of `switches` (with no ring of its own) its new ring switch, reading each open map and map file once. */
export async function syncPlacedRingSwitches(app: App, assets: AssetService, switches: readonly TokenRingSwitch[]): Promise<void> {
  if (switches.length === 0) return;
  const bySwitch = new Map(switches.map(({ id, showRing }) => [id, showRing]));
  const library = assets.loadedTokenAssets();
  const byId = new Map(library.map((token) => [token.id, token]));
  const byArt = new Map<string, TokenAsset>();
  for (const token of library) if (!byArt.has(token.imagePath)) byArt.set(token.imagePath, token);
  const switchOf = (token: PlacedRing): boolean | null => {
    if (token.look?.ring !== undefined || typeof token.imagePath !== 'string') return null;
    const owner = lookLibraryOf({ assetId: token.assetId, imagePath: token.imagePath }, (named) => byId.get(named), (art) => byArt.get(art));
    return owner ? bySwitch.get(owner.id) ?? null : null;
  };
  await applyPlacedRingSwitches(app, switchOf);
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
  const assets = AssetService.getInstance(app);
  await assets.updateAsset(asset.id, { showRing });
  if ((asset.showRing !== false) !== showRing) await syncPlacedRingSwitches(app, assets, [{ id: asset.id, showRing }]);
  app.workspace.trigger(REFRESH_ASSETS);
}

/** Gives every placed token `switchOf` matches its new ring switch, on open maps and in map files. */
async function applyPlacedRingSwitches(app: App, switchOf: (token: PlacedRing) => boolean | null): Promise<void> {
  const open = new Set<string>();
  const switched = (token: PlacedRing): Partial<TokenEntity> | null => {
    const showRing = switchOf(token);
    return showRing !== null && (token.showRing !== false) !== showRing ? { showRing } : null;
  };
  for (const view of openMaps(app)) {
    const store = view.getStore();
    const state = store.getState();
    if (state.mapPath) open.add(state.mapPath);
    const entries = Object.values(state.objects.tokens).flatMap((token) => {
      const changes = switched(token);
      return changes ? [{ id: token.id, changes }] : [];
    });
    if (entries.length) runUntracked(store, () => state.updateTokens(entries));
    // An undo of a step taken before does not bring the switch from before back.
    view.changeTokensInHistory?.(switched);
  }

  for (const file of app.vault.getFiles()) {
    if (file.extension !== 'atlasmap' || open.has(file.path)) continue;
    try {
      if (mapWithRings(await app.vault.read(file), switchOf) === null) continue;
      await processKept(app, file, (latest) => mapWithRings(latest, switchOf) ?? latest);
    } catch (error) {
      console.error(`[Atlas] Could not set the token ring in ${file.path}:`, error);
    }
  }
}
