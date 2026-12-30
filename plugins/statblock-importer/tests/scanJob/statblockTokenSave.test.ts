import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { TokenLibrary } from '../../src/atlas/atlasLibrary';
import { chosenArt } from '../../src/scanJob/book/artChoice';
import type { BookDraft } from '../../src/scanJob/book/bookDraft';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import { importList } from '../../src/scanJob/book/importList';
import { undoPreview } from '../../src/scanJob/book/importUndo';
import { libraryNow } from '../../src/scanJob/book/libraryTokens';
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
/** As a book imports it: with Atlas's tokens as they are now. */
const saveWithLibrary = async (vault: MemoryVault, draft: BookDraft, library: LibraryStandIn): ReturnType<typeof save> => save(vault, draft, pictures().draw, 'with', library, undefined, await libraryNow(library));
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

describe('a token of Atlas\'s library chosen as art', () => {
  const PATH = 'Atlas/tokens/Cleric old1.png';
  const choose = (id = 'statblock-1'): DraftAction => ({ type: 'setArt', id, art: chosenArt({ kind: 'token', tokenId: 'old1', imagePath: PATH, name: 'Cleric', linkedNote: null }) });
  const held = (statblockPath?: string, collectionId = 'c1'): { library: LibraryStandIn; vault: MemoryVault } => {
    const library = tokenLibrary([{ id: 'c1', name: 'Monsters' }, { id: 'c2', name: 'Party' }]);
    const vault = memoryVault();
    library.hold({ collectionId, name: 'Cleric', ...(statblockPath ? { statblockPath } : {}) });
    vault.pictures.set(PATH, bytesOf('the cleric'));
    return { library, vault };
  };
  const imageOf = (vault: MemoryVault, name: string): unknown => frontmatterOf(vault.files.get(pathOf(name))).image;

  it('is the statblock\'s token itself, whatever collection it lies in: none is made, and only its note is given to it', async () => {
    for (const collection of ['c1', 'c2']) {
      const { library, vault } = held(undefined, collection);
      const { draft, finished, failed } = await imported(vault, book(IN_MONSTERS, choose()), library);
      expect([library.made, library.updated, imageOf(vault, 'Aboleth'), failed]).toEqual([[], [{ id: 'old1', change: { statblockPath: pathOf('Aboleth') } }], PATH, 0]);
      expect(finished.statblocks).toContain('statblock-1');
      const done = change(draft, { type: 'imported', from: book(IN_MONSTERS, choose()), finished, at: 1 });
      expect(importList(done).waiting).toEqual([]);
      const again = await imported(vault, change(done, { type: 'setField', id: 'statblock-1', key: 'hp', value: 4 }), library);
      expect([library.made.length, library.updated.length, again.draft.library]).toEqual([0, 1, []]);
    }
  });

  it('stays with the note it belongs to, unless the vault holds that no more', async () => {
    const { library, vault } = held('Party/Cleric.md');
    vault.files.set('Party/Cleric.md', 'a note');
    await imported(vault, book(IN_MONSTERS, choose()), library);
    expect([library.made, library.updated, imageOf(vault, 'Aboleth')]).toEqual([[], [], PATH]);
    const gone = held('Party/Cleric.md');
    await imported(gone.vault, book(IN_MONSTERS, choose()), gone.library);
    expect(gone.library.updated).toEqual([{ id: 'old1', change: { statblockPath: pathOf('Aboleth') } }]);
  });

  it('is the one chosen of several that show one picture, and none of them where a picture alone was chosen', async () => {
    const twins = (): { library: LibraryStandIn; vault: MemoryVault } => {
      const { library, vault } = held();
      library.hold({ collectionId: 'c1', name: 'Cleric' });
      const list = library.list;
      return { library: { ...library, list: async (id) => (await list(id)).map((token) => ({ ...token, imagePath: PATH })) }, vault };
    };
    const { library, vault } = twins();
    await imported(vault, book(IN_MONSTERS, choose()), library);
    expect([library.made, library.updated.map(({ id }) => id)]).toEqual([[], ['old1']]);
    const other = twins();
    await imported(other.vault, book(IN_MONSTERS, { type: 'setArt', id: 'statblock-1', art: { kind: 'vault', path: PATH } }), other.library);
    expect([other.library.made, other.library.updated, imageOf(other.vault, 'Aboleth')]).toEqual([[], [], PATH]);
  });

  it('is shown by every statblock it is chosen for, and is the first one\'s', async () => {
    const { library, vault } = held();
    await imported(vault, book(IN_MONSTERS, choose('statblock-3'), choose('statblock-1')), library);
    expect([library.made, library.updated.map(({ change }) => change), imageOf(vault, 'Aboleth'), imageOf(vault, 'Goblin')]).toEqual([[], [{ statblockPath: pathOf('Aboleth') }], PATH, PATH]);
  });

  it('is never given other art: a square of the page chosen after it makes the statblock a token of its own', async () => {
    const { library, vault } = held();
    const first = await imported(vault, book(IN_MONSTERS, choose()), library);
    await imported(vault, change(first.draft, CROPPED), library);
    expect([made(library), library.updated.length]).toEqual([[['Aboleth', 'png 1 300 80 400 180', pathOf('Aboleth')]], 1]);
  });

  it('leaves the token an import made of other art as it is, which is the statblock\'s again with that art', async () => {
    const { library, vault } = held();
    const cropped = await imported(vault, book(IN_MONSTERS, CROPPED), library);
    const chosen = await imported(vault, change(cropped.draft, choose()), library);
    expect(imageOf(vault, 'Aboleth')).toBe(PATH);
    await imported(vault, change(chosen.draft, CROPPED), library);
    expect([library.made.length, library.updated, imageOf(vault, 'Aboleth')]).toEqual([1, [{ id: 'old1', change: { statblockPath: pathOf('Aboleth') } }], 'Atlas/tokens/Aboleth 1.png']);
  });

  it('waits with its statblock where Atlas could not give it the note', async () => {
    const { library, vault } = held();
    library.refuse.add('Cleric');
    const { failed, finished } = await imported(vault, book(IN_MONSTERS, choose()), library);
    expect([failed, finished.statblocks.includes('statblock-1'), finished.begun]).toEqual([1, false, ['statblock-1']]);
  });

  it('is told as the statblock\'s token, and is as it was before after Undo import', async () => {
    const { library } = held();
    const [own] = await library.list('c1');
    const over = bookOver(book(IN_MONSTERS, choose()), { atlas: () => atlasWith({ tokens: library }) });
    await over.book.save();
    const { summary, lastImport, draft } = over.store.getState();
    expect([summary?.notes.find(({ path }) => path === pathOf('Aboleth'))?.token, summary?.library]).toEqual([true, null]);
    expect(lastImport && draft && undoPreview(lastImport, draft)).toMatchObject({ notes: 3, tokens: 0, changedTokens: 0 });
    await over.book.undo();
    expect([library.made, library.removed, await library.list('c1'), over.store.getState().undone?.changed]).toEqual([[], [], [own], 0]);
  });
});

describe('Undo import, of what the user changed in Atlas since', () => {
  it('leaves a token it made that they changed, still the book\'s, and takes the others out', async () => {
    const library = tokenLibrary();
    const over = bookOver(book(IN_MONSTERS, CROPPED, { type: 'addToken', name: 'Rat', crop: BAT }), { atlas: () => atlasWith({ tokens: library }) });
    await over.book.save();
    const [aboleth] = (await library.list('c1')).filter(({ name }) => name === 'Aboleth');
    await library.update(aboleth?.id ?? '', { name: 'Aboleth, wounded' });
    await over.book.undo();
    const { draft, undone } = over.store.getState();
    expect([(await library.list('c1')).map(({ name }) => name), undone?.tokens, undone?.changed]).toEqual([['Aboleth, wounded'], 1, 1]);
    expect(draft?.library.map(({ tokenId }) => tokenId)).toEqual([aboleth?.id]);
  });

  it('leaves their own token with the note they gave it since', async () => {
    const library = tokenLibrary();
    const id = library.hold({ collectionId: 'c1', name: 'Cleric' });
    const over = bookOver(book(IN_MONSTERS, { type: 'setArt', id: 'statblock-1', art: { kind: 'vault', path: 'Atlas/tokens/Cleric old1.png' } }), { atlas: () => atlasWith({ tokens: library }) });
    await over.book.save();
    await library.update(id, { statblockPath: 'Campaign.md' });
    await over.book.undo();
    expect((await library.list('c1'))[0]?.statblockPath).toBe('Campaign.md');
  });
});

describe('a token asked for again', () => {
  it('has its picture again where the vault lost that and Atlas still has the token', async () => {
    const vault = memoryVault();
    const library = tokenLibrary();
    const first = await imported(vault, book(IN_MONSTERS, CROPPED), library);
    const again = change(first.draft, { type: 'again', kind: 'statblock', id: 'statblock-1' });
    const own = { id: 't1', change: { image: 'png 1 300 80 400 180' } };
    await saveWithLibrary(vault, again, library);
    expect([library.made.length, library.updated]).toEqual([1, [own]]);
    vault.pictures.set('Atlas/tokens/Aboleth 1.png', bytesOf('there again'));
    await saveWithLibrary(vault, again, library);
    expect(library.updated).toEqual([own]);
  });
});

describe('a picture of the vault that is no token\'s', () => {
  it('makes the statblock a token', async () => {
    const [library, vault] = [tokenLibrary(), memoryVault()];
    vault.pictures.set('Art/mine.png', bytesOf('mine'));
    await imported(vault, book(IN_MONSTERS, { type: 'setArt', id: 'statblock-1', art: { kind: 'vault', path: 'Art/mine.png' } }), library);
    expect(made(library)).toEqual([['Aboleth', 'mine', pathOf('Aboleth')]]);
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
