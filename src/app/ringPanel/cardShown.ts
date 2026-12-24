import type { App } from 'obsidian';
import type { Size } from '../imageProcessing/imageJob';
import type { TokenPreview } from '../packages/components/asset-manager/token-creator/types';
import { cropReset } from '../packages/components/asset-manager/token-creator/cropMath';
import type { LookArt } from '../tokenLooks/lookTypes';
import { resolveShownLook } from '../tokenLooks/resolveLook';
import type { ShownLook } from '../tokenLooks/shownLook';
import { cardArt } from './cardArt';
import { cardFramed, type RingDefaults } from './cardFrame';
import type { ArtSource } from './vellum/artReadings';
import { cardArtSource } from './vellum/artSources';

/** Whether an edited token's stored look of its whole art is what its card draws: it has one, and neither its picture nor its crop was changed. */
export function keepsStoredArt(preview: TokenPreview, defaults: RingDefaults): boolean {
  if (!preview.storedArt || preview.file) return false;
  const { imageScale, imagePosition } = cropReset(preview, cardFramed(preview, defaults));
  return preview.imageScale === imageScale && preview.imagePosition.x === imagePosition.x && preview.imagePosition.y === imagePosition.y;
}

/** Whether the whole picture of a card's art is there, so art can come over its ring: an upload, or an edited token's stored one. */
export const hasWholeArt = (preview: TokenPreview, defaults: RingDefaults): boolean =>
  preview.file !== null || preview.storedArt?.size !== undefined || keepsStoredArt(preview, defaults);

/** `shown` wearing `art` as its whole picture. */
export const withArt = (shown: ShownLook, art: LookArt): ShownLook =>
  ({ ...shown, art: { picture: { kind: 'vault', path: art.picture }, scale: art.scale, x: art.x, y: art.y } });

/** What a card shows, its art of `size` where the card's zoom and drag put it (or its stored whole art), as its portrait draws it. */
export function cardShownLook(preview: TokenPreview, defaults: RingDefaults, size: Size): ShownLook {
  const shown = resolveShownLook(preview, null, defaults.defaultRing, defaults.ringOf);
  if (keepsStoredArt(preview, defaults)) return withArt(shown, preview.storedArt!.art);
  return withArt(shown, cardArt(preview.previewUrl, preview.imageScale, preview.imagePosition, size, shown.ring !== null));
}

/**
 * The art a card shows, as vellum reads it: its stored whole art where it draws that, else its upload or picture. An
 * upload whose small copy is still being made is read already, by its card. Null for a card without art.
 */
export function cardSource(app: App, preview: TokenPreview, defaults: RingDefaults): ArtSource | null {
  const keeps = !preview.file && (preview.storedArt?.size !== undefined || keepsStoredArt(preview, defaults));
  const url = keeps ? preview.storedArt!.url : preview.previewUrl || (preview.file ? `upload:${preview.id}` : '');
  return url ? cardArtSource(app, { file: preview.file, storedArt: keeps ? preview.storedArt : undefined, artPath: preview.artPath }, url) : null;
}
