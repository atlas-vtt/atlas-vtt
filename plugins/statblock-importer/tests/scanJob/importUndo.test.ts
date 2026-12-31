import { beforeAll, describe, expect, it, vi } from 'vitest';
import { chosenArt } from '../../src/scanJob/book/artChoice';
import { standInCanvas } from '../support/letterCanvas';
import type { DraftArt } from '../../src/scanJob/book/bookDraft';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import { saveStateOf } from '../../src/scanJob/book/saveState';
import { ART, BAT, book, bytesOf, pictures, propertiesOf, save } from './bookSaveSupport';
import { bookOver, type BookOver } from './scanBookSupport';
import { drawnOn, makeExtraction } from './scanJobFixtures';
import { atlasWith, fiveE, memoryVault, tokenLibrary, type LibraryStandIn, type MemoryVault } from './scanFixtures';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
  standInCanvas();
});

const ABOLETH = 'Bestiary/Aboleth.md';
const IN_MONSTERS: DraftAction = { type: 'chooseCollection', collectionId: 'c1' };
const ABOLETH_ART: DraftAction = { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } };
const UNTICK_ABOLETH: DraftAction = { type: 'toggle', id: 'statblock-1' };

/** The vault's notes and pictures as they are now. */
function snapshot(vault: MemoryVault): { files: Map<string, string>; pictures: Map<string, ArrayBuffer> } {
  return { files: new Map(vault.files), pictures: new Map(vault.pictures) };
}

/** A book imported once with Aboleth's art as a token of the library, then opened again to pick more. */
async function importedOnce(): Promise<BookOver & { library: LibraryStandIn }> {
  const library = tokenLibrary();
  const over = bookOver(book(IN_MONSTERS, ABOLETH_ART), { atlas: () => atlasWith({ tokens: library }) });
  await over.book.save();
  expect(over.store.getState().step).toBe('saved');
  over.book.reopen();
  return { ...over, library };
}

describe('an Import of fewer statblocks than an earlier one', () => {
  it('leaves the notes and tokens the earlier Import made for an unticked statblock as they are', async () => {
    const over = await importedOnce();
    const aboleth = over.vault.files.get(ABOLETH);
    const token = over.store.getState().draft?.library[0];
    over.book.edit(UNTICK_ABOLETH);
    over.book.edit({ type: 'setField', id: 'statblock-3', key: 'hp', value: 9 });
    await over.book.save();
    expect(over.store.getState().step).toBe('saved');
    expect([over.vault.trashed, over.library.removed]).toEqual([[], []]);
    expect(over.vault.files.get(ABOLETH)).toBe(aboleth);
    expect(propertiesOf(aboleth).image).toBe(token?.imagePath);
    expect((await over.library.list('c1')).map((each) => each.id)).toEqual([token?.tokenId]);
    expect(over.store.getState().draft?.library).toEqual([token]);
  });

  it('without Atlas\'s library, leaves the picture an earlier Import drew for an unticked statblock', async () => {
    const vault = memoryVault();
    const first = await save(vault, book(ABOLETH_ART), pictures().draw);
    const before = snapshot(vault);
    const second = await save(vault, draftReducer(first.draft, UNTICK_ABOLETH), pictures().draw);
    expect(second.failed).toBe(0);
    expect(vault.trashed).toEqual([]);
    expect(snapshot(vault)).toEqual(before);
    expect(second.draft.saved).toEqual(first.draft.saved);
  });
});

describe('art an Undo import takes away', () => {
  /** A token of the Book imported and then chosen for a statblock, or its picture named by the statblock's note; the Import taken back. */
  async function takenBack(art: (token: { readonly id: string; readonly imagePath: string }) => DraftArt | null) {
    const library = tokenLibrary();
    const read = [fiveE(1, 'Aboleth'), fiveE(3, 'Goblin')];
    const { extraction } = makeExtraction(read, 4, { atlas: atlasWith({ tokens: library }) });
    const [aboleth = '', goblin = ''] = await drawnOn(extraction, read);
    extraction.book.edit({ type: 'tickAll', included: false });
    const { book: over, history, store } = extraction;
    over.edit(IN_MONSTERS);
    over.edit({ type: 'addToken', name: 'Hero', crop: ART });
    await over.save();
    over.reopen();
    const [token] = await library.list('c1');
    if (!token) throw new Error('No token was made.');
    over.edit({ type: 'toggle', id: aboleth });
    over.edit({ type: 'setArt', id: aboleth, art: art(token) });
    over.edit({ type: 'toggle', id: goblin });
    await over.undo();
    const artNow = (): unknown => store.getState().draft?.statblocks[0]?.art;
    return { extraction, book: over, history, store, artNow };
  }

  it.each([
    ['its token, chosen in Atlas\'s panel', (token: { readonly id: string; readonly imagePath: string }): DraftArt | null => chosenArt({ kind: 'token', tokenId: token.id, imagePath: token.imagePath, name: 'Hero', linkedNote: null })],
    ['its picture', (token: { readonly id: string; readonly imagePath: string }): DraftArt => ({ kind: 'vault', path: token.imagePath })],
  ])('is no statblock\'s any more where it was %s, on no step back either, and the next Import is whole', async (_, art) => {
    const { extraction, book: over, history, store, artNow } = await takenBack(art);
    expect(artNow()).toBeNull();
    history.undo();
    expect(artNow()).toBeNull();
    await over.save();
    expect([store.getState().saving, store.getState().step]).toEqual([{ kind: 'idle' }, 'saved']);
    await extraction.dispose();
  });

  it('is any other\'s as before', async () => {
    const { extraction, artNow } = await takenBack(() => ({ kind: 'vault', path: 'Pictures/Mine.png' }));
    expect(artNow()).toEqual({ kind: 'vault', path: 'Pictures/Mine.png' });
    await extraction.dispose();
  });
});

describe('Undo import', () => {
  it('forgets where the notes it takes away came from, and no other\'s', async () => {
    const read = [fiveE(1, 'Aboleth'), fiveE(3, 'Goblin')];
    const { extraction, books, vault } = makeExtraction(read, 4);
    await drawnOn(extraction, read);
    extraction.book.edit({ type: 'setFolder', folder: 'Bestiary' });
    extraction.book.edit({ type: 'tickAll', included: true });
    await extraction.book.save();
    await books.origins.flush();
    vault.change(ABOLETH, `${vault.files.get(ABOLETH) ?? ''}My own lines.\n`);
    expect([books.origins.of(ABOLETH), books.origins.of('Bestiary/Goblin.md')]).not.toContain(null);
    await extraction.book.undo();
    expect([books.origins.of(ABOLETH) === null, books.origins.of('Bestiary/Goblin.md')]).toEqual([false, null]);
    await extraction.dispose();
  });

  it('takes back exactly what the last Import did, and puts back the files it wrote over', async () => {
    const over = await importedOnce();
    const draft = over.store.getState().draft;
    const before = snapshot(over.vault);
    over.book.edit(UNTICK_ABOLETH);
    over.book.edit({ type: 'setField', id: 'statblock-3', key: 'hp', value: 9 });
    over.book.edit({ type: 'setArt', id: 'statblock-5', art: { kind: 'crop', crop: BAT } });
    await over.book.save();
    expect(snapshot(over.vault)).not.toEqual(before);
    await over.book.undo();
    const state = over.store.getState();
    expect(snapshot(over.vault)).toEqual(before);
    expect(over.library.removed).toEqual([['t2']]);
    expect([state.undone?.removed, state.undone?.restored, state.undone?.kept, state.undone?.tokens]).toEqual([[], ['Bestiary/Ogre.md', 'Bestiary/Goblin.md'], [], 1]);
    expect([state.draft?.saved, state.draft?.library]).toEqual([draft?.saved, draft?.library]);
    expect(state.draft && saveStateOf(state.draft)).toBe('changed');
  });

  it('puts back a picture the Import moved to the trash, and keeps a file changed since', async () => {
    const vault = memoryVault();
    vault.pictures.set('Pictures/Aboleth.png', bytesOf('the user\'s picture'));
    const first = await save(vault, book(ABOLETH_ART), pictures().draw);
    const over = bookOver(first.draft, {}, vault);
    const before = snapshot(vault);
    over.book.edit({ type: 'setArt', id: 'statblock-1', art: { kind: 'vault', path: 'Pictures/Aboleth.png' } });
    over.book.edit({ type: 'setField', id: 'statblock-3', key: 'hp', value: 9 });
    await over.book.save();
    expect(vault.trashed).toEqual(['Bestiary/art/Aboleth.png']);
    vault.files.set('Bestiary/Goblin.md', `${vault.files.get('Bestiary/Goblin.md') ?? ''}The GM's own lines.\n`);
    const goblin = vault.files.get('Bestiary/Goblin.md');
    await over.book.undo();
    expect(over.store.getState().undone?.kept).toEqual(['Bestiary/Goblin.md']);
    expect(snapshot(vault)).toEqual({ ...before, files: new Map([...before.files, ['Bestiary/Goblin.md', goblin ?? '']]) });
  });

  it('of the first Import removes what it made and keeps the template it wrote', async () => {
    const over = bookOver(book(ABOLETH_ART));
    await over.book.save();
    await over.book.undo();
    expect([...over.vault.files.keys(), ...over.vault.pictures.keys()]).toEqual([]);
    expect(over.store.getState().draft?.saved).toEqual([]);
  });
});

describe('a picture an Import lets go', () => {
  it('stays while a note that names it could not be written, and goes once the note is', async () => {
    const vault = memoryVault();
    vault.pictures.set('Pictures/Aboleth.png', bytesOf('the user\'s picture'));
    const first = await save(vault, book(ABOLETH_ART), pictures().draw);
    const vaultArt = book(ABOLETH_ART, { type: 'setArt', id: 'statblock-1', art: { kind: 'vault', path: 'Pictures/Aboleth.png' } });
    const again = { ...vaultArt, saved: first.draft.saved };
    const failing: MemoryVault = { ...vault, replace: () => Promise.reject(new Error('The note is locked.')) };
    const stopped = await save(failing, again, pictures().draw);
    expect(stopped.failed).toBe(1);
    expect(propertiesOf(vault.files.get(ABOLETH)).image).toBe('Bestiary/art/Aboleth.png');
    expect([vault.trashed, vault.pictures.has('Bestiary/art/Aboleth.png')]).toEqual([[], true]);
    const done = await save(vault, { ...again, saved: stopped.draft.saved }, pictures().draw);
    expect(done.failed).toBe(0);
    expect([propertiesOf(vault.files.get(ABOLETH)).image, vault.trashed]).toEqual(['Pictures/Aboleth.png', ['Bestiary/art/Aboleth.png']]);
  });
});
