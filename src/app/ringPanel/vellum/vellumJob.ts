import type { App } from 'obsidian';
import { storedArtExtension } from '../../services/assetImageFiles';
import { writeLookPicture } from '../../services/storedArt';
import type { LookBackground, Vellum } from '../../tokenLooks/lookTypes';
import type { ShownLook } from '../../tokenLooks/shownLook';
import { trashVaultItems } from '../../utils/trashVaultItem';
import { dropHeld, holdPicture } from '../heldPictures';
import type { ArtSource } from './artReadings';
import { STORED_VELLUM, vellumPicture } from './makeVellum';
import { vellumShows } from './vellumShows';

/** One token's vellum as a host asks for it: what it is a picture of, and nothing else of the token's look. */
export interface VellumAsk {
  /** Names the vellum's file and seeds its skin: the token's name, so its duplicates share one. */
  readonly seed: string;
  /** The art the token shows; a still of it stands for art that moves, which casts no shadow. */
  readonly art: ArtSource;
  /** The token's look as drawn, its art where it lies; its background does not count. */
  readonly shown: ShownLook;
  readonly vellum: Vellum;
  /** Came by itself with a ring: it shows only where enough of its art is see-through. */
  readonly auto: boolean;
}

/** Where a made vellum's picture is kept until its token is stored: the vault, a dialog's held pictures, a plugin call's own. */
export interface VellumKeeper {
  /** Keeps `picture`; gives the path a look names it by. */
  keep(name: string, picture: Blob): Promise<string>;
  /** Lets go of a picture it kept that no token took. */
  letGo(path: string): Promise<void> | void;
}

/** Written into Atlas's assets folder as a look's picture Atlas made, and trashed where no token takes it. */
export function vaultKeeper(app: App): VellumKeeper {
  return {
    keep: async (name, picture) => {
      const bytes = await picture.arrayBuffer();
      return writeLookPicture(app, name, bytes, storedArtExtension(bytes));
    },
    letGo: async (path) => {
      const file = app.vault.getFileByPath(path);
      await trashVaultItems(app, file ? [file] : [], (gone, error) => {
        if (error) console.error('[Vellum] Could not trash a vellum no token took:', gone.path, error);
      });
    },
  };
}

/** Held in memory until the dialog it was made in saves (`holdPicture`), and let go at once where it is not taken. */
export const heldKeeper: VellumKeeper = {
  keep: (name, picture) => Promise.resolve(holdPicture(new File([picture], `${name}.webp`, { type: picture.type }))),
  letGo: (path) => dropHeld([path]),
};

/** A vellum made and kept for its host, which lets go of it (`release`) where it does not use it after all. */
export interface MadeVellum {
  readonly background: LookBackground;
  readonly release: () => void;
}

/** The host a vellum is made for: whether it still asks for it, and what it does with it. */
export interface VellumHost {
  /**
   * Whether the host still asks for this vellum: asked once it is painted, before anything is kept, and again once it
   * is kept. A newer choice of the GM on what it is a picture of (ring, background, art) says no; any other says yes.
   */
  readonly wanted: () => boolean;
  /**
   * Takes the vellum, at once after `wanted` said yes; null where none shows (the art covers it) or none could be
   * made. A take that throws lets go of it.
   */
  readonly take: (made: MadeVellum | null) => void | Promise<void>;
}

/**
 * Makes the vellum `ask` names for `host`: paints it first, then asks whether it is still wanted, and only then keeps it
 * (`keeper`) and hands it over. What nobody takes leaves nothing behind, no file and no held picture.
 */
export async function makeVellum(ask: VellumAsk, keeper: VellumKeeper, host: VellumHost): Promise<void> {
  let made: MadeVellum | null = null;
  try {
    const art = await ask.art.load();
    const painted = await vellumPicture({ seed: ask.seed, artKey: ask.art.key, art: () => Promise.resolve(art.still), shown: ask.shown, vellum: ask.vellum, moving: art.moving }, STORED_VELLUM);
    if (!host.wanted()) return;
    if (painted && vellumShows(painted.clear, ask.auto)) {
      const path = await keeper.keep(`${ask.seed} vellum`, painted.picture);
      const release = (): void => { void keeper.letGo(path); };
      if (!host.wanted()) return release();
      made = { background: { picture: path, vellum: ask.vellum, ...(ask.auto && { auto: true as const }) }, release };
    }
  } catch (error) {
    console.warn(`[Vellum] ${ask.seed} gets no vellum:`, error);
    if (!host.wanted()) return;
  }
  try {
    await host.take(made);
  } catch (error) {
    made?.release();
    throw error;
  }
}
