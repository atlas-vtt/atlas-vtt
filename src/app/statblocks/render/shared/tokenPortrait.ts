import { useMemo } from 'react';
import { TFile, type App } from 'obsidian';
import type { TokenVitals } from '../../../services/statblockVitalsSync';
import { artSrc } from '../../../services/artStills';
import { useArtStills } from '../../../react/hooks/useArtStills';
import type { PortraitLook } from '../../../packages/components/shared/TokenPortrait';
import { usePortraitLook } from '../../../packages/components/shared/tokenPortraitElement';

/** A token's art as a statblock shows it in place of the statblock's own image. */
export interface StatblockPortrait {
  src: string;
  ringColor?: string | undefined;
  showRing?: boolean | undefined;
  /** What other plugins draw on the token (`AtlasApi.tokens.addLook`). */
  look?: PortraitLook | undefined;
}

/**
 * The art of `tokens`, resolved to a URL: a statblock shown for a token shows
 * the token's art, so the creature never looks different from the token on the
 * map. Tokens of different art (variants sharing the statblock) leave the
 * note's own picture.
 */
export function useTokenPortrait(app: App, tokens: readonly TokenVitals[]): StatblockPortrait | undefined {
  const arts = new Set(tokens.flatMap((candidate) => (candidate.imagePath ? [candidate.imagePath] : [])));
  const token = arts.size === 1 ? tokens.find((candidate) => candidate.imagePath) : undefined;
  const path = token?.imagePath;
  const ringColor = token?.ringColor;
  const showRing = token?.showRing;
  // One token's portrait wears its look by its id; several of one art wear the look of the art.
  const look = usePortraitLook(path ? { id: tokens.length === 1 ? token?.id : undefined, imagePath: path, ringColor, showRing } : null);

  // A video's first frame shows once it was taken
  const stillsTaken = useArtStills(app);
  return useMemo((): StatblockPortrait | undefined => {
    if (!path) return undefined;
    const file = app.vault.getAbstractFileByPath(path);
    const src = file instanceof TFile ? artSrc(app, file) : null;
    return src === null ? undefined : { src, ringColor, showRing, look };
  }, [app, path, ringColor, showRing, look, stillsTaken]);
}
