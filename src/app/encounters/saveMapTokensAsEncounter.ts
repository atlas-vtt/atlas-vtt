import { App as ObsidianApp } from 'obsidian';
import type { StoreApi } from 'zustand';
import type { ViewAtlasState } from '../storeFactory';
import type { TokenEntity, TokenStateSnapshot } from '../types';
import type { GridSystem } from '../grid/GridSystem';
import { tokenToFile } from '../resources/resourceFileFormat';
import { libraryTokenOf } from '../characters/playerCharacters';
import { AssetService, type TokenAsset } from '../services/AssetService';
import { carriedLook, lookLibraryOf } from '../tokenLooks/resolveLook';
import { captureFormation, formationGridFromOptions } from './encounterFormation';
import { saveEncounter, type EncounterTokenDraft } from './encounterSaveService';
import { t } from '../i18n';
import { showNotice } from '../ui/notice';

/** Token nearest the group's centroid becomes the anchor, so the encounter spawns centred on the viewport. */
function orderByCentroidDistance(tokens: TokenEntity[]): TokenEntity[] {
  const cx = tokens.reduce((sum, t) => sum + t.x, 0) / tokens.length;
  const cy = tokens.reduce((sum, t) => sum + t.y, 0) / tokens.length;
  return [...tokens].sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy));
}

/**
 * The token's state as the encounter's file holds it; where it is put down is the encounter's to say. The
 * encounter travels without the library token (`carriedLook`), so it takes that one's look along.
 */
function snapshotTokenState(token: TokenEntity, library: TokenAsset | null): TokenStateSnapshot {
  const { id: _id, x: _x, y: _y, instanceNumber: _instanceNumber, offMap: _offMap, ...state } = token;
  return tokenToFile({ ...state, ...carriedLook(token, library) }) as TokenStateSnapshot;
}

/**
 * Save the given map tokens as an encounter in the scene's collection, recording their
 * grid-relative layout and full state so spawning the encounter later reproduces them exactly.
 */
export async function saveMapTokensAsEncounter(
  app: ObsidianApp,
  store: StoreApi<ViewAtlasState>,
  gridSystem: GridSystem | null,
  tokenIds: string[],
): Promise<void> {
  const allTokens = store.getState().objects.tokens;
  const tokens = tokenIds
    .map((id) => allTokens[id])
    .filter((t): t is TokenEntity => !!t && typeof t.imagePath === 'string' && t.imagePath.length > 0);

  if (tokens.length === 0) {
    showNotice(t('encounter.noImage'));
    return;
  }

  const assetService = AssetService.getInstance(app);
  const library = await assetService.getTokenAssets();
  const ordered = orderByCentroidDistance(tokens);
  const grid = formationGridFromOptions(gridSystem?.getOptions());
  const { formation, slots } = captureFormation(ordered.map((t) => ({ x: t.x, y: t.y, size: t.size })), grid);

  const mapPath = store.getState().mapPath;
  const collectionId = (mapPath && assetService.getCollectionForMap(mapPath)) || assetService.getDefaultCollectionId();
  // A copied collection's scenes still name the original's tokens, so the encounter's own collection is asked first.
  const own = library.filter((asset) => asset.collection === collectionId);

  // The library token a placement came from, as an encounter made in the asset manager names it: a
  // token delete finds the encounter by it. A placement no library token stands behind keeps its own id.
  const drafts = ordered.map((token, index): EncounterTokenDraft => {
    const character = token.kind === 'character' ? token : null;
    const draft: EncounterTokenDraft = {
      id: (libraryTokenOf(token, own) ?? libraryTokenOf(token, library))?.id ?? token.id,
      name: character?.name ?? t('initiative.token'),
      imagePath: token.imagePath,
      cell: slots[index]!.cell,
      offset: slots[index]!.offset,
      // The look it shows on the map, whichever library token the encounter names
      state: snapshotTokenState(token, lookLibraryOf(token, (id) => library.find((asset) => asset.id === id), (art) => library.find((asset) => asset.imagePath === art))),
    };
    if (token.size !== undefined) draft.size = token.size;
    if (character?.statblockPath) draft.statblockPath = character.statblockPath;
    return draft;
  });

  await saveEncounter(app, assetService, collectionId, drafts, formation);
}
