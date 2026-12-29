import { useEffect } from 'react';
import type { App } from 'obsidian';
import { cardFramed, type RingDefaults } from '../../../../ringPanel/cardFrame';
import { keepsStoredArt } from '../../../../ringPanel/cardShown';
import { cropReset } from './cropMath';
import type { TokenPreview, TokenPreviewPatch } from './types';
import type { TokenPreviewsApi } from './useTokenPreviews';

/** `preview` with its card on its stored whole art, where the token has it: it looks as before, and moves whole. */
export function onStoredArt(preview: TokenPreview, size: { width: number; height: number }, defaults: RingDefaults): TokenPreviewPatch {
  const storedArt = preview.storedArt && { ...preview.storedArt, size };
  return { storedArt, previewUrl: storedArt?.url ?? preview.previewUrl, ...cropReset({ ...preview, storedArt }, cardFramed(preview, defaults)) };
}

/** Turns an edited token's card to the whole art its look keeps, once that has loaded; a card changed meanwhile stays on what it shows. */
export function useStoredArt(app: App | null, { previews, current, update }: Pick<TokenPreviewsApi, 'previews' | 'current' | 'update'>, defaults: RingDefaults): void {
  const waiting = previews.find((preview) => preview.storedArt && !preview.storedArt.size && !preview.file);
  const url = waiting?.storedArt?.url;
  useEffect(() => {
    if (!url || !app) return undefined;
    let wanted = true;
    const image = new Image();
    image.onload = () => {
      const preview = current().find((each) => each.storedArt?.url === url);
      if (!wanted || !preview || image.naturalWidth === 0 || !keepsStoredArt(preview, defaults)) return;
      update(preview.id, onStoredArt(preview, { width: image.naturalWidth, height: image.naturalHeight }, defaults));
    };
    image.onerror = () => {
      // The vault can still list an unreadable whole picture. Show the saved crop and leave the look intact.
      const preview = current().find((each) => each.storedArt?.url === url);
      if (wanted && preview) update(preview.id, { storedArt: undefined });
    };
    image.src = url;
    return () => { wanted = false; };
    // Once per art: a ring chosen or a name typed meanwhile starts nothing anew.
  }, [app, url]);
}
