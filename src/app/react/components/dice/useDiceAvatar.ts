import { useMemo } from 'react';
import { TFile } from 'obsidian';
import { useAtlasUI } from '../../root/AtlasUIContext';
import { useOptionalAtlasStore } from '../../ViewStoreContext';
import type { DiceRollResult } from '../../../types/diceTypes';
import { AssetService, type TokenAsset } from '../../../services/AssetService';
import { TokenStatblockLinkService } from '../../../services/TokenStatblockLinkService';
import type { DiceAvatar, RollSourcePresentation } from './diceSourcePresentation';
import { artSrc } from '../../../services/artStills';
import { useArtStills } from '../../hooks/useArtStills';
import { libraryTokenSubject } from '../../../tokenLooks/portraitLook';

/**
 * Resolves the avatar for a roll at render time rather than storing a URL with
 * the roll: resource URLs do not survive a restart, and a token may have been
 * given new artwork since. The map token's current image wins, then the library
 * token linked to the statblock (the one the roll recorded, where several are),
 * then the token image recorded with the roll, then the statblock's own art. The
 * ring follows the map token, so the avatar matches the canvas; without one it
 * follows the library token drawn with that artwork, and any other image (a
 * statblock's raw art) is shown unframed.
 *
 * A roll shown with a `presentation` (the player window's) has exactly its portrait, or
 * none: nothing is looked up for it.
 */
export function useDiceAvatar(source: DiceRollResult['source'], presentation?: RollSourcePresentation | null): DiceAvatar | null {
  const { app } = useAtlasUI();
  const lookup = presentation === undefined ? source : undefined;
  const tokenId = lookup?.tokenId;
  // One selector per field: selecting the token itself would re-render on every move.
  // Outside a map view, and for a token the store does not hold, avatars come from the statblock or the roll.
  const currentImagePath = useOptionalAtlasStore(
    (state): string | undefined => (tokenId ? state.objects?.tokens?.[tokenId]?.imagePath : undefined),
    undefined,
  );
  const mapShowRing = useOptionalAtlasStore(
    (state): boolean | undefined => (tokenId ? state.objects?.tokens?.[tokenId]?.showRing : undefined),
    undefined,
  );
  const ringColor = useOptionalAtlasStore(
    (state): string | undefined => (tokenId ? state.objects?.tokens?.[tokenId]?.ringColor : undefined),
    undefined,
  );
  const mapLook = useOptionalAtlasStore((state) => (tokenId ? state.objects?.tokens?.[tokenId]?.look : undefined), undefined);
  const mapAssetId = useOptionalAtlasStore((state) => (tokenId ? state.objects?.tokens?.[tokenId]?.assetId : undefined), undefined);
  // ponytail: read per render, so a re-link shows on the next re-render (the log
  // ticks every 10 s); subscribe to metadataCache 'changed' if that is too slow.
  const assets = AssetService.getInstance(app);
  const linkedToken = lookup?.statblockPath ? linkedLibraryToken(assets, lookup.statblockPath, lookup.tokenImagePath) : null;
  const statblockFile = lookup?.statblockPath
    ? app.vault.getAbstractFileByPath(lookup.statblockPath)
    : null;
  const statblockImagePath =
    statblockFile instanceof TFile
      ? TokenStatblockLinkService.getInstance(app).readStatblockImage(statblockFile)
      : null;
  const imagePath = currentImagePath ?? linkedToken?.imagePath ?? lookup?.tokenImagePath ?? statblockImagePath;
  const file = imagePath ? app.vault.getAbstractFileByPath(imagePath) : null;
  const imageFile = file instanceof TFile ? file : null;
  const libraryToken = currentImagePath === undefined && imageFile ? assets.findTokenAssetByImagePath(imageFile.path) : null;
  const showRing = currentImagePath !== undefined
    ? mapShowRing !== false
    : libraryToken ? libraryToken.showRing !== false : false;

  // A video's first frame shows once it was taken
  const stillsTaken = useArtStills(app);
  const found = useMemo((): DiceAvatar | null => {
    const src = imageFile ? artSrc(app, imageFile) : null;
    if (src === null || !imageFile) return null;
    // The look the canvas draws the map token in; else the library token's drawn with that art; any other art unframed
    const token = currentImagePath !== undefined
      ? { id: tokenId, assetId: mapAssetId, imagePath: currentImagePath, look: mapLook, showRing: mapShowRing, ringColor }
      : libraryToken ? libraryTokenSubject(libraryToken) : { imagePath: imageFile.path, showRing: false };
    return { src, showRing, ringColor, token };
  }, [app, imageFile, showRing, ringColor, stillsTaken, currentImagePath, tokenId, mapAssetId, mapLook, mapShowRing, libraryToken]);
  return presentation === undefined ? found : presentation?.avatar ?? null;
}

/** The library token linked to a statblock: the one with the roll's recorded image where several are, else the first. */
function linkedLibraryToken(assets: AssetService, statblockPath: string, recordedImagePath: string | undefined): TokenAsset | null {
  const linked = assets.loadedTokenAssets().filter((asset) => asset.statblockPath === statblockPath);
  return linked.find((asset) => asset.imagePath === recordedImagePath) ?? linked[0] ?? null;
}
