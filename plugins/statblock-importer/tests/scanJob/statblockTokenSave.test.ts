import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { TokenLibrary } from '../../src/atlas/atlasLibrary';
import { chosenArt } from '../../src/scanJob/book/artChoice';
import type { BookDraft } from '../../src/scanJob/book/bookDraft';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import { withToken } from '../../src/scanJob/book/statblockTokens';
import { ART, BAT, book, bytesOf, frontmatterOf, pictures, save, WITH_INITIALS } from './bookSaveSupport';
import { bookOver } from './scanBookSupport';
import { atlasWith, memoryVault, tokenLibrary, type LibraryStandIn, type MemoryVault } from './scanFixtures';

const IN_MONSTERS: DraftAction = { type: 'chooseCollection', collectionId: 'c1' };
const CROPPED: DraftAction = { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } };
const pathOf = (name: string): string => `Bestiary/${name}.md`;

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

const imported = (vault: MemoryVault, draft: BookDraft, library: TokenLibrary | null): ReturnType<typeof save> => save(vault, draft, pictures().draw, 'with', library);
/** The tokens made, by name: several are made at once, in whatever order their pictures are drawn. */
const made = (library: LibraryStandIn): unknown[] => library.made.map((token) => [token.name, token.image, token.statblockPath]).sort();
const change = (draft: BookDraft, ...actions: DraftAction[]): BookDraft => actions.reduce(draftReducer, draft);

describe('a statblock without art', () => {
  it('gets a token of its initials, linked to its note, which names no picture; saved again nothing is made twice', async () => {
    const vault = memoryVault();
    const library = tokenLibrary();
    const first = await imported(vault, book(IN_MONSTERS, WITH_INITIALS, CROPPED), library);
    expect(made(library)).toEqual([['Aboleth', 'png 1 300 80 400 180', pathOf('Aboleth')], ['Goblin', 'initials G 500', pathOf('Goblin')], ['Ogre', 'initials O 500', pathOf('Ogre')]]);
    expect(frontmatterOf(vault.files.get(pathOf('Goblin')))).not.toHaveProperty('image');
    expect(withToken(first.draft)).toEqual(new Set(['statblock-1', 'statblock-3', 'statblock-5']));
    const files = new Map(vault.files);
    const again = await imported(vault, first.draft, library);
    expect([library.made.length, library.updated, vault.files, again.draft]).toEqual([3, [], files, first.draft]);
  });

  it('keeps that token when it is given art or another name, so a map that placed it keeps it', async () => {
    const vault = memoryVault();
    const library = tokenLibrary();
    const first = await imported(vault, book(IN_MONSTERS, WITH_INITIALS), library);
    const { tokenId } = first.draft.library.find(({ of }) => of.id === 'statblock-1') ?? {};
    const renamed = await imported(vault, change(first.draft, { type: 'setField', id: 'statblock-1', key: 'name', value: 'Elder Aboleth' }), library);
    expect(library.updated).toEqual([{ id: tokenId, change: { name: 'Elder Aboleth', image: 'initials EA 500' } }]);
    await imported(vault, change(renamed.draft, CROPPED), library);
    expect([library.made.length, library.updated.at(-1)]).toEqual([3, { id: tokenId, change: { image: 'png 1 300 80 400 180' } }]);
  });

  it('stays a note alone where the user wants no such tokens, or without Atlas\'s library', async () => {
    const library = tokenLibrary();
    expect(withToken((await imported(memoryVault(), book(IN_MONSTERS), library)).draft).size).toBe(0);
    expect(withToken((await imported(memoryVault(), book(WITH_INITIALS), null)).draft).size).toBe(0);
    expect(library.made).toEqual([]);
  });
});

describe('art that is the picture of a token in Atlas\'s library', () => {
  const choose = async (statblockPath?: string): Promise<{ library: LibraryStandIn; vault: MemoryVault; own: unknown; action: DraftAction }> => {
    const library = tokenLibrary();
    const vault = memoryVault();
    const tokenId = library.hold({ collectionId: 'c1', name: 'Cleric', ...(statblockPath ? { statblockPath } : {}) });
    const [own] = await library.list('c1');
    const imagePath = own?.imagePath ?? '';
    vault.pictures.set(imagePath, bytesOf('the cleric'));
    return { library, vault, own, action: { type: 'setArt', id: 'statblock-1', art: chosenArt({ kind: 'token', tokenId, imagePath, name: 'Cleric', linkedNote: statblockPath ?? null }) } };
  };

  it('makes the statblock a token of its own name from that picture, and leaves the one chosen exactly as it was, linked to a note or not', async () => {
    for (const linked of [undefined, 'Party/Cleric.md']) {
      const { library, vault, own, action } = await choose(linked);
      await imported(vault, book(IN_MONSTERS, action), library);
      expect([made(library), library.updated, library.removed]).toEqual([[['Aboleth', 'the cleric', pathOf('Aboleth')]], [], []]);
      expect((await library.list('c1'))[0]).toEqual(own);
      expect(frontmatterOf(vault.files.get(pathOf('Aboleth')))).toMatchObject({ image: 'Atlas/tokens/Aboleth 1.png' });
    }
  });

  it('is left as it was by Undo import too', async () => {
    const { library, own, action } = await choose();
    const over = bookOver(book(IN_MONSTERS, action), { atlas: () => atlasWith({ tokens: library }), vaultPicture: () => Promise.resolve(bytesOf('the cleric')) });
    await over.book.save();
    expect(over.store.getState().step).toBe('saved');
    await over.book.undo();
    expect([library.removed, await library.list('c1')]).toEqual([[['t1']], [own]]);
  });
});

describe('a token drawn on the pages for a statblock', () => {
  const drawn = (name: string, statblock?: string): DraftAction => ({ type: 'addToken', name, crop: BAT, ...(statblock ? { statblock } : {}) });

  it('is the statblock\'s token: linked to its note, which names its picture, and no second one is made beside it', async () => {
    const vault = memoryVault();
    const library = tokenLibrary();
    const { draft } = await imported(vault, book(IN_MONSTERS, WITH_INITIALS, drawn('Goblin', 'statblock-3')), library);
    expect(made(library).filter((token) => (token as string[])[0] === 'Goblin')).toEqual([['Goblin', 'png 4 10 10 74 74', pathOf('Goblin')]]);
    expect(String(frontmatterOf(vault.files.get(pathOf('Goblin'))).image)).toMatch(/^Atlas\/tokens\/Goblin/);
    expect(withToken(draft)).toEqual(new Set(['statblock-1', 'statblock-3', 'statblock-5']));
  });

  it('follows the statblock\'s name where that is corrected after, and is one of its own once the user names it otherwise', async () => {
    const library = tokenLibrary();
    await imported(memoryVault(), book(IN_MONSTERS, drawn('Goblin', 'statblock-3'), { type: 'setField', id: 'statblock-3', key: 'name', value: 'Goblin Boss' }), library);
    expect(made(library)).toEqual([['Goblin Boss', 'png 4 10 10 74 74', pathOf('Goblin Boss')]]);
    const named = tokenLibrary();
    await imported(memoryVault(), book(IN_MONSTERS, drawn('Goblin', 'statblock-3'), { type: 'renameToken', id: 't1', name: 'Old tree' }), named);
    expect(made(named)).toEqual([['Old tree', 'png 4 10 10 74 74', undefined]]);
  });

  it('is linked by the name the user gave it, and one imported before its statblock is linked once that has a note', async () => {
    const vault = memoryVault();
    const library = tokenLibrary();
    const alone = await imported(vault, book(IN_MONSTERS, drawn('Cave bat'), { type: 'renameToken', id: 't1', name: 'goblin ' }, { type: 'chooseScope', scope: 'tokens' }), library);
    expect([made(library), withToken(alone.draft).size]).toEqual([[['goblin', 'png 4 10 10 74 74', undefined]], 0]);
    const both = await imported(vault, change(alone.draft, { type: 'chooseScope', scope: 'ticked' }), library);
    expect([library.made.length, library.updated]).toEqual([1, [{ id: 't1', change: { statblockPath: pathOf('Goblin') } }]]);
    expect(withToken(both.draft)).toEqual(new Set(['statblock-3']));
  });
});
