import { useEffect, useRef } from 'react';
import type { App, TFile } from 'obsidian';
import { cardFramed, type RingDefaults } from '../../../../ringPanel/cardFrame';
import { whenArtSrc } from '../../../../services/artStills';
import { cropReset } from './cropMath';
import type { TokenPreview, TokenPreviewPatch } from './types';
import type { TokenPreviewsApi } from './useTokenPreviews';

/** `preview` with its card on its stored whole art, where the token has it: it looks as before, and moves whole. */
export function onStoredArt(preview: TokenPreview, size: { width: number; height: number }, defaults: RingDefaults): TokenPreviewPatch {
  const storedArt = preview.storedArt && { ...preview.storedArt, size };
  return { storedArt, previewUrl: storedArt?.url ?? preview.previewUrl, ...cropReset({ ...preview, storedArt }, cardFramed(preview, defaults)) };
}

/** The vault file at `path`, where it is one. */
const fileAt = (app: App, path: string | undefined): TFile | null => (path ? app.vault.getFileByPath(path) : null);

/**
 * Gives each edited token's card what it loads from the vault: the whole art its look keeps, which its crop waits for
 * (`updatedPreview`), and the first frame of a video that had none yet.
 */
export function useStoredArt(app: App | null, previews: Pick<TokenPreviewsApi, 'previews' | 'current' | 'update'>, defaults: RingDefaults): void {
  // By the card's art, not its address: two tokens can keep the same picture, and a name typed meanwhile starts nothing anew.
  const asked = useRef(new WeakSet<object>());
  const askedFrames = useRef(new Set<string>());
  const latest = useRef({ ...previews, defaults });
  latest.current = { ...previews, defaults };
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => { closed.current = true; };
  }, []);
  useEffect(() => {
    if (!app) return;
    const cardWhere = (is: (card: TokenPreview) => boolean): TokenPreview | undefined => (closed.current ? undefined : latest.current.current().find(is));
    for (const { id, storedArt, file, previewUrl, artPath } of previews.previews) {
      if (file) continue;
      const video = previewUrl ? null : fileAt(app, artPath);
      if (video && !askedFrames.current.has(id)) {
        askedFrames.current.add(id);
        void whenArtSrc(app, video).then((frame) => {
          if (frame && cardWhere((card) => card.id === id && !card.file && !card.previewUrl)) latest.current.update(id, { previewUrl: frame });
        });
      }
      if (!storedArt || storedArt.size || asked.current.has(storedArt)) continue;
      asked.current.add(storedArt);
      const image = new Image();
      const settle = (): void => {
        const card = cardWhere((each) => each.storedArt === storedArt);
        const size = { width: image.naturalWidth, height: image.naturalHeight };
        // The vault can still list an unreadable whole picture. Show the saved crop and leave the look intact.
        if (card) latest.current.update(card.id, size.width > 0 ? onStoredArt(card, size, latest.current.defaults) : { storedArt: undefined });
      };
      image.onload = settle;
      image.onerror = settle;
      image.src = storedArt.url;
    }
  }, [app, previews.previews]);
}
