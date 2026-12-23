import { lookPictures, movedLook } from '../tokenLooks/lookPictures';
import { portraitPictureUrl } from '../tokenLooks/portraitLook';
import type { PictureRef } from '../tokenLooks/shownLook';
import type { TokenLook } from '../tokenLooks/lookTypes';

/**
 * Pictures chosen from the computer in a ring panel whose host saves later (the creator, Edit token): held in memory
 * under an address of their own, which a look names in place of a vault path until its token is saved. A token that
 * is never saved leaves no file.
 */
const held = new Map<string, File>();

/** Holds `file` until a save stores it; returns the address a look names it by meanwhile. */
export function holdPicture(file: File): string {
  const address = URL.createObjectURL(file);
  held.set(address, file);
  return address;
}

/** Where a panel's drawing loads a picture its look names: a held one from its address, any other as `pictureUrl` says. */
export const withHeldPictures = (pictureUrl: (picture: PictureRef) => string | null) => (picture: PictureRef): string | null =>
  (picture.kind === 'vault' && held.has(picture.path) ? picture.path : pictureUrl(picture));

/** Where a panel and a card load the pictures of a look that may name held ones. */
export const panelPictureUrl = withHeldPictures(portraitPictureUrl);

/** Whether `look` names a picture not stored yet. */
export const holdsPictures = (look: TokenLook | undefined): boolean => lookPictures(look).some((path) => held.has(path));

/**
 * Stores the held pictures of the looks one save writes, each once however many looks name it (a background set on
 * a selection of cards), by `store`, which returns its vault path.
 */
export class HeldPictureStore {
  private readonly stored = new Map<string, Promise<string>>();

  constructor(private readonly store: (file: File) => Promise<string>) {}

  /** `look` with every held picture it names stored and named by its vault path; `look` itself where it names none. */
  async look<T extends TokenLook | undefined>(look: T): Promise<T> {
    const paths = new Map<string, string>();
    for (const address of lookPictures(look)) {
      const file = held.get(address);
      if (!file) continue;
      let path = this.stored.get(address);
      if (!path) {
        path = this.store(file);
        this.stored.set(address, path);
        // A failed store is tried again by the next look that names it.
        path.catch(() => this.stored.delete(address));
      }
      paths.set(address, await path);
    }
    return paths.size === 0 ? look : movedLook(look, (address) => paths.get(address) ?? null) ?? look;
  }
}
