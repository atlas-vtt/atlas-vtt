import { lookPictures, movedLook } from '../tokenLooks/lookPictures';
import { portraitPictureUrl } from '../tokenLooks/portraitLook';
import type { PictureRef } from '../tokenLooks/shownLook';
import type { TokenLook } from '../tokenLooks/lookTypes';

/**
 * Pictures of looks whose host saves later (the creator, Edit token): chosen from the computer in a ring panel, or a vellum
 * made there. Held in memory under an address of their own, which a look names in place of a vault path until its token
 * is saved. A token that is never saved leaves no file.
 */
const held = new Map<string, File>();

/** Holds `file` until a save stores it; returns the address a look names it by meanwhile. */
export function holdPicture(file: File): string {
  const address = URL.createObjectURL(file);
  held.set(address, file);
  return address;
}

/** Whether `path` is the address of a picture held now. */
export const isHeld = (path: string): boolean => held.has(path);

/** Where a panel and a card load the pictures of a look that may name held ones: those from their address. */
export const panelPictureUrl = (picture: PictureRef): string | null =>
  (picture.kind === 'vault' && held.has(picture.path) ? picture.path : portraitPictureUrl(picture));

/** Whether `look` names a picture not stored yet. */
export const holdsPictures = (look: TokenLook | undefined): boolean => lookPictures(look).some(isHeld);

/** Stores the held pictures of the looks one save writes, each once however many looks name it (a background set on a selection of cards). */
export class HeldPictureStore {
  private readonly stored = new Map<string, Promise<string>>();

  /** `store` writes one, converted as a background, and returns its vault path. */
  constructor(private readonly store: (file: File) => Promise<string>) {}

  /** `look` with every held picture stored and named by its vault path; `look` itself where it names none. */
  async look<T extends TokenLook | undefined>(look: T): Promise<T> {
    const paths = new Map<string, string>();
    for (const address of lookPictures(look)) {
      const picture = held.get(address);
      if (!picture) continue;
      let path = this.stored.get(address);
      if (!path) {
        path = this.store(picture);
        this.stored.set(address, path);
        // A failed store is tried again by the next look that names it.
        path.catch(() => this.stored.delete(address));
      }
      paths.set(address, await path);
    }
    return paths.size === 0 ? look : movedLook(look, (address) => paths.get(address) ?? null) ?? look;
  }
}

const keepers = new Set<() => Iterable<string>>();

/**
 * Keeps every held picture `named` gives while it is registered: the owner of the looks that name them (an open
 * creator's cards, a closed creator's draft, an open Edit token dialog). Returns what ends it.
 */
export function keepHeld(named: () => Iterable<string>): () => void {
  keepers.add(named);
  return () => { keepers.delete(named); };
}

/** Lets go of every held picture no keeper names, whoever chose it: an owner calls it as it goes. */
export function releaseHeld(): void {
  const kept = new Set<string>();
  for (const named of keepers) for (const address of named()) kept.add(address);
  dropHeld([...held.keys()].filter((address) => !kept.has(address)));
}

/** Runs `save`, which stores the held pictures `named` gives, keeping them until it ends whoever closes meanwhile. */
export async function whileHeld<T>(named: () => Iterable<string>, save: () => Promise<T>): Promise<T> {
  const stopHolding = keepHeld(named);
  try {
    return await save();
  } finally {
    stopHolding();
    releaseHeld();
  }
}

/** Lets go of the held pictures at `addresses`: a vellum nothing took. */
export function dropHeld(addresses: Iterable<string>): void {
  for (const address of addresses) if (held.delete(address)) URL.revokeObjectURL(address);
}
