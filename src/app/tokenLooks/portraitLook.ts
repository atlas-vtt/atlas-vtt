import { dataUrlToArrayBuffer } from '../audio/dataUrl';
import { lookSource, type LookSubject } from './lookSource';
import type { PortraitLook } from './portraitLayout';
import type { LookHolder } from './lookTypes';
import type { LookChange, PictureRef } from './shownLook';

/** Blob addresses of pictures inlined as data URIs (the built-in rings), by the data URI. */
const blobs = new Map<string, string>();

/**
 * Where a portrait loads `picture` from (`lookSource.pictureUrl`). A picture inlined in the bundle as a data URI goes
 * as a blob made once: a portrait names it in its inline style, which every portrait would otherwise parse again (#137).
 */
export function portraitPictureUrl(picture: PictureRef): string | null {
  const url = lookSource.pictureUrl(picture);
  if (url === null || !url.startsWith('data:')) return url;
  let blob = blobs.get(url);
  if (blob === undefined) {
    const type = /^data:([^;,]+)/.exec(url)?.[1] ?? '';
    blob = URL.createObjectURL(new Blob([dataUrlToArrayBuffer(url)], { type }));
    blobs.set(url, blob);
  }
  return blob;
}

/** Lets go of the blobs `portraitPictureUrl` made, when Atlas unloads. */
export function releasePortraitPictures(): void {
  for (const blob of blobs.values()) URL.revokeObjectURL(blob);
  blobs.clear();
}

/** The look `token` shows now, for a portrait (`lookSource`). */
export function portraitLookOf(token: LookSubject): PortraitLook {
  return { shown: lookSource.shownLook(token), pictureUrl: portraitPictureUrl };
}

/** Calls `listener` whenever the look of `token` may have changed; returns what stops it. */
export function onTokenLookChange(token: LookSubject, listener: () => void): () => void {
  return lookSource.onChange((change: LookChange<LookSubject>) => {
    if (change.all || change.touches(token)) listener();
  });
}

/** A library token as far as its portraits need it. */
interface LibraryToken extends LookHolder {
  readonly id: string;
  readonly imagePath?: string | undefined;
}

/**
 * What a portrait of a library token resolves its look from: the token by its id, its record's look and switch carried
 * along for a source that knows no library token of that id. Art no library token is known for wears the default ring.
 */
export function libraryTokenSubject(token: LibraryToken | null): LookSubject {
  return token ? { assetId: token.id, imagePath: token.imagePath ?? '', library: { look: token.look, showRing: token.showRing } } : { imagePath: '' };
}
