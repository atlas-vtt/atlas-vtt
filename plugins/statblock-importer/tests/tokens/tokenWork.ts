import type { App } from 'obsidian';
import { memoryApp, type MemoryApp } from '../scanJob/scanFixtures';
import type { BookWork } from '../../src/book/bookWork';
import type { Crop } from '../../src/scanJob/book/bookDraft';
import { appWithPictures, atlasTokens, type AtlasTokens, type HeldToken } from './atlasTokens';
import { openBook, squarePicture, type OpenedBook } from './tokenBookRig';

/** Atlas's library, its pictures in the vault, and books opened over both, each by its own PDF. */
export interface Shelf {
  readonly atlas: AtlasTokens;
  readonly app: App;
  /** The vault's notes and folders, beside Atlas's pictures. */
  readonly vault: MemoryApp;
  readonly pictures: Map<string, string>;
  /** A book of the shelf, by the letter its PDF's hash repeats; its work made. */
  open(letter: string): Promise<OpenedBook & { readonly work: BookWork }>;
}

export function shelf(): Shelf {
  const vault = memoryApp();
  const { app, pictures } = appWithPictures(vault);
  const atlas = atlasTokens(pictures);
  return {
    atlas,
    app,
    vault,
    pictures,
    open: async (letter) => {
      const opened = await openBook({ library: atlas, app, sha: letter.repeat(64), path: `Books/${letter}.pdf`, picture: squarePicture });
      return { ...opened, work: opened.job.open() };
    },
  };
}

/** A square of page 2 at `x`, its corners between hundredths of a point as a drag leaves them. */
export function square(x: number): Crop {
  return { page: 2, rect: [x + 0.125, 40.375, x + 120.125, 160.375] };
}

/** Draws a token of each name on the book, side by side. */
export function draw(work: BookWork, ...names: string[]): void {
  names.forEach((name, at) => work.book.edit({ type: 'addToken', name, crop: square(40 + at * 130) }));
}

/** The book's token of `name`, its id in the book. */
export function tokenNamed(work: BookWork, name: string): string {
  const id = work.store.getState().draft?.tokens.find((token) => token.name === name)?.id;
  if (!id) throw new Error(`The book has no token ${name}.`);
  return id;
}

/** Imports the book's tokens into `collectionId`, chosen as the import's dialog chooses it. */
export async function importInto(work: BookWork, collectionId: string): Promise<void> {
  work.book.edit({ type: 'chooseCollection', collectionId });
  await work.book.save();
}

/** The ids in Atlas the book's draft ties its tokens to. */
export function tiedIds(work: BookWork): string[] {
  return work.store.getState().draft?.library.map((token) => token.tokenId) ?? [];
}

/** Atlas's tokens `ids` as they are now, copied. */
export function tokensNow(atlas: AtlasTokens, ids: readonly string[]): (HeldToken | null)[] {
  return ids.map((id) => {
    const token = atlas.held.get(id);
    return token ? { ...token } : null;
  });
}
