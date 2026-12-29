import { useEffect, useRef } from 'react';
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

/** Turns each edited token's card to the whole art its look keeps, once that has loaded; a card changed meanwhile stays on what it shows. */
export function useStoredArt(app: App | null, previews: Pick<TokenPreviewsApi, 'previews' | 'current' | 'update'>, defaults: RingDefaults): void {
  // By the card's art, not its address: two tokens can keep the same picture, and a name typed meanwhile starts nothing anew.
  const asked = useRef(new WeakSet<object>());
  const latest = useRef({ ...previews, defaults });
  latest.current = { ...previews, defaults };
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => { closed.current = true; };
  }, []);
  useEffect(() => {
    if (!app) return;
    for (const { storedArt, file } of previews.previews) {
      if (!storedArt || storedArt.size || file || asked.current.has(storedArt)) continue;
      asked.current.add(storedArt);
      const cardOf = (): TokenPreview | undefined => (closed.current ? undefined : latest.current.current().find((each) => each.storedArt === storedArt));
      const image = new Image();
      image.onload = () => {
        const preview = cardOf();
        if (!preview || image.naturalWidth === 0 || !keepsStoredArt(preview, latest.current.defaults)) return;
        latest.current.update(preview.id, onStoredArt(preview, { width: image.naturalWidth, height: image.naturalHeight }, latest.current.defaults));
      };
      image.onerror = () => {
        // The vault can still list an unreadable whole picture. Show the saved crop and leave the look intact.
        const preview = cardOf();
        if (preview) latest.current.update(preview.id, { storedArt: undefined });
      };
      image.src = storedArt.url;
    }
  }, [app, previews.previews]);
}
