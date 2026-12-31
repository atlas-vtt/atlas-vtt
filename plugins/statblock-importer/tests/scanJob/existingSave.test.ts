import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { DraftAction } from '../../src/scanJob/book/draftReducer';
import { ART, book, pictures, propertiesOf, save } from './bookSaveSupport';
import { bookOver, type BookOver } from './scanBookSupport';
import { atlasWith, memoryVault, tokenLibrary, type LibraryStandIn } from './scanFixtures';

const ABOLETH = 'Bestiary/Aboleth.md';
const IN_MONSTERS: DraftAction = { type: 'chooseCollection', collectionId: 'c1' };
const ABOLETH_ART: DraftAction = { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } };
const NOT_OGRE: DraftAction = { type: 'toggle', id: 'statblock-5' };

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

/**
 * Aboleth and Goblin imported once, with Aboleth's token, then the draft lost: the user fixed
 * Aboleth's hit points in the note and wrote into it. The book is read afresh, all three ticked,
 * Goblin's armour class changed in the book; a token of Aboleth's name that the book did not make
 * lies in the collection too.
 */
async function importedAgain(): Promise<BookOver & { library: LibraryStandIn }> {
  const vault = memoryVault();
  const library = tokenLibrary();
  const first = await save(vault, book(IN_MONSTERS, ABOLETH_ART, NOT_OGRE), pictures().draw, 'with', library);
  expect(first.failed).toBe(0);
  const text = vault.files.get(ABOLETH) ?? '';
  vault.files.set(ABOLETH, `${text.replace('hp: 150', 'hp: 7').replace('\n---\n', '\nlair: The flooded vault\n---\n')}My own lines.\n`);
  library.hold({ collectionId: 'c1', name: 'Aboleth' });
  library.made.length = 0;
  const over = bookOver(book(IN_MONSTERS, ABOLETH_ART, { type: 'setField', id: 'statblock-3', key: 'ac', value: 19 }), { atlas: () => atlasWith({ tokens: library }) }, vault);
  await over.book.save();
  return { ...over, library };
}

function asked(over: BookOver): readonly string[] {
  const { saving } = over.store.getState();
  return saving.kind === 'asking' ? saving.matches.map((match) => match.name) : [];
}

describe('a book imported again after its draft lost what an earlier import made', () => {
  it('asks once, before it writes anything, about the statblocks that exist', async () => {
    const over = await importedAgain();
    expect(asked(over)).toEqual(['Aboleth', 'Goblin']);
    expect([...over.vault.files.keys()].sort()).toEqual([ABOLETH, 'Bestiary/Goblin.md']);
    expect([over.library.made, over.library.updated]).toEqual([[], []]);
  });

  it('on Replace changes the notes and the token in place: the user\'s fixes, properties and lines stay, the book\'s edits are written', async () => {
    const over = await importedAgain();
    await over.book.answer('replace');
    const { vault, library, store } = over;
    expect([...vault.files.keys()].sort()).toEqual([ABOLETH, 'Bestiary/Goblin.md', 'Bestiary/Ogre.md']);
    expect(propertiesOf(vault.files.get(ABOLETH))).toMatchObject({ hp: 7, lair: 'The flooded vault', image: 'Atlas/tokens/Aboleth 1.png' });
    expect(vault.files.get(ABOLETH)).toContain('My own lines.');
    expect(propertiesOf(vault.files.get('Bestiary/Goblin.md')).ac).toBe(19);
    expect([library.made.map((token) => token.name), library.updated, library.removed]).toEqual([[], [{ id: 't1', change: { image: 'png 1 300 80 400 180', tags: ['Deep Dwellers'] } }], []]);
    const { draft, step } = store.getState();
    expect(step).toBe('saved');
    expect(draft?.statblocks[0]?.fields.hp).toBe(7);
    expect(draft?.library.map((token) => token.tokenId)).toEqual(['t1']);
  });

  it('finds the token in whatever collection the user keeps it by now, and makes none in the one chosen', async () => {
    const vault = memoryVault();
    const library = tokenLibrary([{ id: 'c1', name: 'Monsters' }, { id: 'c2', name: 'Party' }]);
    await save(vault, book(IN_MONSTERS, ABOLETH_ART, NOT_OGRE), pictures().draw, 'with', library);
    const over = bookOver(book({ type: 'chooseCollection', collectionId: 'c2' }, ABOLETH_ART, NOT_OGRE), { atlas: () => atlasWith({ tokens: library }) }, vault);
    await over.book.save();
    await over.book.answer('replace');
    expect([over.store.getState().step, library.made.length, over.store.getState().draft?.library.map(({ tokenId }) => tokenId)]).toEqual(['saved', 1, ['t1']]);
  });

  it('after Replace, asks nothing and writes nothing when saved again', async () => {
    const over = await importedAgain();
    await over.book.answer('replace');
    const files = new Map(over.vault.files);
    const calls = JSON.stringify([over.library.made, over.library.updated, over.library.removed]);
    over.book.reopen();
    await over.book.save();
    expect(over.store.getState().step).toBe('saved');
    expect(over.vault.files).toEqual(files);
    expect(JSON.stringify([over.library.made, over.library.updated, over.library.removed])).toBe(calls);
  });

  it('Undo after Replace keeps the notes and tokens it took in, which were there before', async () => {
    const over = await importedAgain();
    await over.book.answer('replace');
    await over.book.undo();
    expect(over.library.removed).toEqual([]);
    expect([...over.vault.files.keys()].sort()).toEqual([ABOLETH, 'Bestiary/Goblin.md']);
  });

  it('on Keep both writes copies beside them and touches no token it did not make; saved again it asks nothing', async () => {
    const over = await importedAgain();
    await over.book.answer('keepBoth');
    expect([...over.vault.files.keys()].sort()).toEqual(['Bestiary/Aboleth 2.md', ABOLETH, 'Bestiary/Goblin 2.md', 'Bestiary/Goblin.md', 'Bestiary/Ogre.md']);
    expect([over.library.made.map((token) => token.statblockPath), over.library.updated, over.library.removed]).toEqual([['Bestiary/Aboleth 2.md'], [], []]);
    over.book.reopen();
    await over.book.save();
    expect([asked(over), over.store.getState().step, over.vault.files.size, over.library.made.length]).toEqual([[], 'saved', 5, 1]);
  });

  it('on Skip writes only what did not exist and keeps the skipped statblocks ticked', async () => {
    const over = await importedAgain();
    const aboleth = over.vault.files.get(ABOLETH);
    await over.book.answer('skip');
    expect([...over.vault.files.keys()].sort()).toEqual([ABOLETH, 'Bestiary/Goblin.md', 'Bestiary/Ogre.md']);
    expect(over.vault.files.get(ABOLETH)).toBe(aboleth);
    expect(propertiesOf(over.vault.files.get('Bestiary/Goblin.md')).ac).toBe(17);
    expect([over.library.made, over.library.updated]).toEqual([[], []]);
    expect(over.store.getState().draft?.statblocks.map((statblock) => statblock.included)).toEqual([true, true, true]);
  });

  it('on Cancel writes nothing', async () => {
    const over = await importedAgain();
    await over.book.answer('cancel');
    expect([over.store.getState().saving, [...over.vault.files.keys()].sort(), over.library.made]).toEqual([{ kind: 'idle' }, [ABOLETH, 'Bestiary/Goblin.md'], []]);
  });
});

describe('a note found that names a picture', () => {
  /** Goblin's note from an import whose draft is lost, naming `image`, taken in by a book that has no art for it. */
  async function replaced(image: string, pictured: boolean): Promise<BookOver & { library: LibraryStandIn }> {
    const vault = memoryVault();
    const library = tokenLibrary();
    await save(vault, book(IN_MONSTERS), pictures().draw, 'with', library);
    await vault.patchProperties(GOBLIN, { image }, []);
    if (pictured) await vault.createBinary(image, new ArrayBuffer(4));
    const missing = (path: string): Promise<ArrayBuffer> => (vault.exists(path) ? Promise.resolve(new ArrayBuffer(4)) : Promise.reject(new Error(`The vault has no picture at ${path}.`)));
    const over = bookOver(book(IN_MONSTERS), { atlas: () => atlasWith({ tokens: library }), vaultPicture: missing }, vault);
    await over.book.save();
    await over.book.answer('replace');
    return { ...over, library };
  }
  const GOBLIN = 'Bestiary/Goblin.md';

  it.each(['Atlas/tokens/gone.png', '[[Goblin.png]]', 'https://pictures.example/goblin.png'])('the vault does not have (%s) keeps naming it, and the import is whole', async (image) => {
    const { store, vault, library } = await replaced(image, false);
    expect([store.getState().saving, store.getState().step]).toEqual([{ kind: 'idle' }, 'saved']);
    expect([propertiesOf(vault.files.get(GOBLIN)).image, library.made]).toEqual([image, []]);
  });

  it('the vault has gives it as the art, and to its token', async () => {
    const { store, library } = await replaced('Pictures/Goblin.png', true);
    expect(store.getState().step).toBe('saved');
    expect(store.getState().draft?.statblocks.find(({ fields }) => fields.name === 'Goblin')?.art).toEqual({ kind: 'vault', path: 'Pictures/Goblin.png' });
    expect(library.made.map((token) => token.name)).toEqual(['Goblin']);
  });
});
