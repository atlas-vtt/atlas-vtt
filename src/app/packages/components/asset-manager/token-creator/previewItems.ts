import { t } from '../../../../i18n';
import { assetNameFromFileName } from '../../../../services/assetImageFiles';
import { NEW_TOKEN_LOOK } from '../../../../tokenLooks/newTokenLook';
import { takesAutoVellum } from '../../../../tokenLooks/lookVellum';
import type { ShownRing } from '../../../../tokenLooks/shownLook';
import { cropReset } from './cropMath';
import type { EditTokenInput, PreviewImage, TokenPreview, TokenPreviewPatch } from './types';

export function revokeIfBlob(url: string): void {
  if (url.startsWith('blob:')) URL.revokeObjectURL(url);
}

/** Lets go of the picture a card shows: its upload's, never an edited token's, whose video's first frame the whole app shows. */
export function releasePreview({ file, previewUrl }: TokenPreview): void {
  if (file) revokeIfBlob(previewUrl);
}

/** Cards show the converted image once it is ready, never the upload itself, which may be far too large to paint cheaply. */
export function previewFromFile(file: File): TokenPreview {
  const baseName = assetNameFromFileName(file.name);
  return {
    id: `token-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`,
    file,
    previewUrl: '',
    name: baseName || t('creator.untitled'),
    ...cropReset({ file }, true),
    look: NEW_TOKEN_LOOK,
    isSelected: true,
    isOptimizing: true,
  };
}

/** The card of an image added to the creator. */
export function previewFromImage(image: PreviewImage): TokenPreview {
  return { ...previewFromFile(image.file), ...image, tags: image.tags ?? [], showRing: image.showRing ?? true, ...image.framing?.crop };
}

/** An edited token's card, `ringOf` giving the ring it shows as it is opened (null for none). */
export function previewFromEdit(token: EditTokenInput, ringOf: (card: Pick<TokenPreview, 'look' | 'showRing'>) => ShownRing | null): TokenPreview {
  const showRing = token.showRing ?? true;
  const ring = ringOf({ look: token.look, showRing });
  return {
    id: token.id,
    tags: token.tags,
    showRing,
    ...(token.look !== undefined && { look: token.look }),
    ...(token.look?.art && token.wholeArtUrl && { storedArt: { art: token.look.art, url: token.wholeArtUrl } }),
    storedRing: showRing,
    hadVellumRing: takesAutoVellum(ring),
    ...(token.imagePath && { artPath: token.imagePath }),
    ...(token.size !== undefined && { size: token.size }),
    file: null,
    previewUrl: token.imageUrl,
    name: token.name,
    ...cropReset({ file: null, storedRing: showRing }, ring !== null),
    isSelected: true,
    isOptimizing: false,
  };
}

/** Whether an edited token's whole art is still to load: a crop made now, by hand or by a ring put on, would be one of its stored picture, and saving that drops the whole. */
export const awaitsWholeArt = ({ file, storedArt }: TokenPreview): boolean => !file && storedArt !== undefined && !storedArt.size;

const withoutCrop = ({ imageScale: _scale, imagePosition: _position, ...rest }: TokenPreviewPatch): TokenPreviewPatch => rest;

/** A card that comes to show a ring, or stops showing one (`framed`, `cardFramed`), starts at that mode's default fit. */
export function updatedPreview(preview: TokenPreview, asked: TokenPreviewPatch, framed: (card: TokenPreview) => boolean): TokenPreview {
  const patch = awaitsWholeArt(preview) && !('storedArt' in asked) ? withoutCrop(asked) : asked;
  const next = { ...preview, ...patch };
  if (!('look' in patch) && !('showRing' in patch)) return next;
  const nowFramed = framed(next);
  return nowFramed !== framed(preview) ? { ...next, ...cropReset(next, nowFramed), ...patch } : next;
}

/** `previews` with the conversion results that had not reached the list yet; an image they replace is given back. */
export function withQueuedPatches(previews: readonly TokenPreview[], patches: ReadonlyMap<string, Partial<TokenPreview>>): TokenPreview[] {
  return previews.map((preview) => {
    const patch = patches.get(preview.id);
    if (!patch) return preview;
    if (patch.previewUrl) revokeIfBlob(preview.previewUrl);
    return { ...preview, ...patch };
  });
}
