import { useCallback, useRef, type RefObject } from 'react';
import { pickFiles } from '../../../../ringPanel/pickFiles';
import type { EditTokenInput } from './types';
import type { TokenPreviewsApi } from './useTokenPreviews';

export interface ReplacedPicture {
  /** The edited token a picture added now is for: the only one, or the one selected; undefined where that is not clear. */
  target: string | undefined;
  /** Gives `target` a new picture. */
  replace: (file: File) => void;
  /** Asks for the picture of one token again; undefined while creating. Its identity holds, since every card reads it. */
  choose: ((id: string) => void) | undefined;
}

/** New pictures for edited tokens: a picture takes the place of one card's, which keeps its look and fields. */
export function useReplacedPicture(editTokens: readonly EditTokenInput[] | null, previews: TokenPreviewsApi, windowRef: RefObject<HTMLElement | null>, saving: boolean): ReplacedPicture {
  const only = editTokens?.length === 1 ? editTokens[0]!.id : undefined;
  const target = only ?? (editTokens && previews.selectedIds.length === 1 ? previews.selectedIds[0] : undefined);

  const replaceOf = (id: string, file: File): void => {
    // The save under way has read the picture before it.
    if (saving) return;
    const shown = previews.current().find((preview) => preview.id === id) ?? editTokens?.find((token) => token.id === id);
    if (!shown) return;
    const { name, tags = [], showRing = true, size } = shown;
    // Only the whole art the picture replaces goes from the look; a token without one stays so, whatever new tokens start with.
    const { art: _art, ...look } = shown.look ?? {};
    previews.addImages([{ file, id, name, tags, showRing, size, look: Object.keys(look).length > 0 ? look : undefined }]);
  };
  const latest = useRef(replaceOf);
  latest.current = replaceOf;
  const choose = useCallback((id: string): void => {
    pickFiles(windowRef.current?.ownerDocument ?? activeDocument, { accept: 'image/*' }, ([file]) => { if (file) latest.current(id, file); });
  }, [windowRef]);

  return { target, replace: (file) => { if (target !== undefined) replaceOf(target, file); }, choose: editTokens ? choose : undefined };
}
