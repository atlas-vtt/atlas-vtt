import { cutKey } from '../../cutOut/cutChoice';
import type { Crop } from './bookDraft';

/** What a picture is made from: the same crop makes the same picture. */
export function cropKey(crop: Crop): string {
  return `${crop.page}|${crop.rect.map((value) => value.toFixed(2)).join(',')}${cutKey(crop.cut)}`;
}

/** What a picture of the vault is, as `cropKey` says it of a square. */
export const vaultKey = (path: string): string => `vault|${path}`;
