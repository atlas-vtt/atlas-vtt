import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { LibraryArt } from '../../src/scanJob/book/bookDraft';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import { ART, book, frontmatterOf, pictures, save } from './bookSaveSupport';
import { bookOver } from './scanBookSupport';
import { atlasWith, memoryVault, tokenLibrary, type LibraryStandIn } from './scanFixtures';

const ABOLETH = 'Bestiary/Aboleth.md';
const IN_MONSTERS: DraftAction = { type: 'chooseCollection', collectionId: 'c1' };

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

/** A token the user made in Atlas before, chosen in Atlas's panel as Aboleth's art. */
function chosen(library: LibraryStandIn, statblockPath?: string): { action: DraftAction; art: LibraryArt } {
  const tokenId = library.hold({ collectionId: 'c1', name: 'Deep one', ...(statblockPath ? { statblockPath } : {}) });
  const art: LibraryArt = { kind: 'library', tokenId, imagePath: `Atlas/tokens/Deep one ${tokenId}.png`, linksNote: statblockPath !== undefined };
  return { action: { type: 'setArt', id: 'statblock-1', art }, art };
}

async function linkOf(library: LibraryStandIn, tokenId: string): Promise<string | null | undefined> {
  return (await library.list('c1')).find((token) => token.id === tokenId)?.statblockPath;
}

describe('a statblock whose art is a token chosen from Atlas\'s library', () => {
  it('makes no token, names the token\'s picture in its note, and links a token that linked no note to it, once', async () => {
    const vault = memoryVault();
    const library = tokenLibrary();
    const { action, art } = chosen(library);
    const first = await save(vault, book(IN_MONSTERS, action), pictures().draw, 'with', library);
    expect(first.failed).toBe(0);
    expect(library.made).toEqual([]);
    expect(library.updated).toEqual([{ id: art.tokenId, change: { statblockPath: ABOLETH } }]);
    expect(await linkOf(library, art.tokenId)).toBe(ABOLETH);
    expect(frontmatterOf(vault.files.get(ABOLETH))).toMatchObject({ image: art.imagePath });
    expect(first.draft.library).toEqual([{ of: { kind: 'art', id: 'statblock-1' }, tokenId: art.tokenId, imagePath: art.imagePath, made: { art: `library|${art.tokenId}`, name: 'Aboleth', statblockPath: ABOLETH }, chosen: true }]);
    const files = new Map(vault.files);
    const again = await save(vault, first.draft, pictures().draw, 'with', library);
    expect([library.made, library.updated.length, library.removed, vault.files, again.draft.library]).toEqual([[], 1, [], files, first.draft.library]);
  });

  it('leaves the link of a token linked to another note, and only uses its picture', async () => {
    const vault = memoryVault();
    const library = tokenLibrary();
    const { action, art } = chosen(library, 'Bestiary/Deep one.md');
    const saved = await save(vault, book(IN_MONSTERS, action), pictures().draw, 'with', library);
    expect([saved.failed, library.made, library.updated]).toEqual([0, [], []]);
    expect(await linkOf(library, art.tokenId)).toBe('Bestiary/Deep one.md');
    expect(frontmatterOf(vault.files.get(ABOLETH))).toMatchObject({ image: art.imagePath });
  });

  it('never changes or removes the chosen token when other art takes its place or the art goes', async () => {
    const vault = memoryVault();
    const library = tokenLibrary();
    const { action, art } = chosen(library);
    const first = await save(vault, book(IN_MONSTERS, action), pictures().draw, 'with', library);
    const cropped = await save(vault, draftReducer(first.draft, { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } }), pictures().draw, 'with', library);
    expect(cropped.failed).toBe(0);
    expect(library.made.map((token) => [token.name, token.image])).toEqual([['Aboleth', 'png 1 300 80 400 180']]);
    expect([library.updated.length, library.removed]).toEqual([1, []]);
    expect(cropped.draft.library.map((token) => [token.tokenId, token.chosen ?? false])).toEqual([['t1', false]]);
    expect(frontmatterOf(vault.files.get(ABOLETH))).toMatchObject({ image: 'Atlas/tokens/Aboleth 1.png' });

    const again = await save(vault, draftReducer(cropped.draft, { type: 'setArt', id: 'statblock-1', art }), pictures().draw, 'with', library);
    // The token the book made for the square stays in the library, where maps may have placed it; the book forgets it.
    expect([again.failed, library.removed, again.draft.library.map((token) => token.tokenId)]).toEqual([0, [], [art.tokenId]]);
    const gone = await save(vault, draftReducer(again.draft, { type: 'setArt', id: 'statblock-1', art: null }), pictures().draw, 'with', library);
    expect([gone.failed, library.removed, gone.draft.library]).toEqual([0, [], []]);
    expect(await linkOf(library, art.tokenId)).toBe(ABOLETH);
  });

  it('keeps the picture its note names where the token is gone from the library', async () => {
    const vault = memoryVault();
    const library = tokenLibrary();
    const { action, art } = chosen(library);
    library.gone.add(art.tokenId);
    const saved = await save(vault, book(IN_MONSTERS, action), pictures().draw, 'with', library);
    expect([saved.failed, library.made, saved.draft.library]).toEqual([1, [], []]);
    expect(frontmatterOf(vault.files.get(ABOLETH))).not.toHaveProperty('image');
  });

  it('names the token\'s picture where the book imports into no collection, and links nothing', async () => {
    const vault = memoryVault();
    const library = tokenLibrary();
    const { action, art } = chosen(library);
    const saved = await save(vault, book(action), pictures().draw, 'with', library);
    expect([saved.failed, library.made, library.updated, saved.draft.library, vault.pictures.size]).toEqual([0, [], [], [], 0]);
    expect(frontmatterOf(vault.files.get(ABOLETH))).toMatchObject({ image: art.imagePath });
  });

  it('stays in the library after Undo import, which takes out only what the book made', async () => {
    const library = tokenLibrary();
    const { action, art } = chosen(library);
    const over = bookOver(book(IN_MONSTERS, action, { type: 'setArt', id: 'statblock-3', art: { kind: 'crop', crop: ART } }), { atlas: () => atlasWith({ tokens: library }) });
    await over.book.save();
    expect(over.store.getState().step).toBe('saved');
    await over.book.undo();
    expect(library.removed).toEqual([['t1']]);
    expect((await library.list('c1')).map((token) => token.id)).toEqual([art.tokenId]);
    expect(over.vault.files.has(ABOLETH)).toBe(false);
    expect(over.store.getState().draft?.library).toEqual([]);
  });
});
