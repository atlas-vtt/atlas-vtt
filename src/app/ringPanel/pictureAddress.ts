import { dataUrlToArrayBuffer } from '../audio/dataUrl';
import { lookSource } from '../tokenLooks/lookSource';
import type { PictureRef } from '../tokenLooks/shownLook';
import { isStaged, stagedUrl } from './stagedPictures';

const blobs = new Map<string, string>();

/**
 * Where the figures load a picture from: a built-in ring's data URL (hundreds of KB) as a blob made
 * once, since every element that named the data URL had the browser parse it again (#137).
 */
export function pictureAddress(picture: PictureRef | null): string | null {
  if (picture?.kind === 'vault' && isStaged(picture.path)) return stagedUrl(picture.path);
  const url = picture ? lookSource.pictureUrl(picture) : null;
  if (!url?.startsWith('data:')) return url;
  let blob = blobs.get(url);
  if (!blob) {
    const type = url.slice(5, url.indexOf(';'));
    blob = URL.createObjectURL(new Blob([dataUrlToArrayBuffer(url)], { type }));
    blobs.set(url, blob);
  }
  return blob;
}
