import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { BookDraft } from '../../src/scanJob/book/bookDraft';
import { draftReducer, type DraftAction } from '../../src/scanJob/book/draftReducer';
import { saveStateOf } from '../../src/scanJob/book/saveState';
import { readNotes } from '../../src/scanJob/book/vaultNotes';
import { ART, book, bytesOf, pictures, propertiesOf, save } from './bookSaveSupport';
import { bookOver, gate } from './scanBookSupport';
import { fiveE, memoryVault, tokenLibrary, type MemoryVault } from './scanFixtures';
import { makeExtraction, settled } from './scanJobFixtures';

const ABOLETH = 'Bestiary/Aboleth.md';
const WITH_ART: DraftAction = { type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: ART } };

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

function edit(vault: MemoryVault, path: string, change: (text: string) => string): void {
  vault.files.set(path, change(vault.files.get(path) ?? ''));
}

async function adopted(vault: MemoryVault, draft: BookDraft): Promise<BookDraft> {
  return draftReducer(draft, { type: 'adopt', notes: await readNotes(vault, draft) });
}

function aboleth(draft: BookDraft): BookDraft['statblocks'][number] | undefined {
  return draft.statblocks.find((statblock) => statblock.id === 'statblock-1');
}

describe('a note the user changed in the vault, taken back into the book', () => {
  it('gives the statblock the note\'s values, a key gone from the note included, and moves the base to them', async () => {
    const vault = memoryVault();
    const first = await save(vault, book(), pictures().draw);
    edit(vault, ABOLETH, (text) => `${text.replace('hp: 150', 'hp: 7').replace(/^languages: .*\n/m, '').replace('\n---\n', '\nlair: The flooded vault\n---\n')}My own lines.\n`);
    const draft = await adopted(vault, first.draft);
    expect(aboleth(draft)?.fields).toMatchObject({ hp: 7, lair: 'The flooded vault' });
    expect(aboleth(draft)?.fields).not.toHaveProperty('languages');
    expect(draft.saved.find((file) => file.path === ABOLETH)?.base).toMatchObject({ hp: 7, lair: 'The flooded vault' });
    expect(await adopted(vault, draft)).toBe(draft);
  });

  it('writes a later edit of the same key in the book at the next save, and keeps the user\'s lines', async () => {
    const vault = memoryVault();
    const first = await save(vault, book(), pictures().draw);
    edit(vault, ABOLETH, (text) => `${text.replace('hp: 150', 'hp: 7')}My own lines.\n`);
    const draft = draftReducer(await adopted(vault, first.draft), { type: 'setField', id: 'statblock-1', key: 'hp', value: 9 });
    const second = await save(vault, draft, pictures().draw);
    expect([second.patched, second.conflicts, propertiesOf(vault.files.get(ABOLETH)).hp]).toEqual([[ABOLETH], [], 9]);
    expect(vault.files.get(ABOLETH)).toContain('My own lines.');
  });

  it('takes a picture the user set in the note as the statblock\'s art, and the next save gives its token that picture in place', async () => {
    const vault = memoryVault();
    vault.pictures.set('Art/Mine.png', bytesOf('png mine'));
    const library = tokenLibrary();
    const first = await save(vault, book({ type: 'chooseCollection', collectionId: 'c1' }, WITH_ART), pictures().draw, 'with', library);
    await vault.patchProperties(ABOLETH, { image: 'Art/Mine.png' }, []);
    const draft = await adopted(vault, first.draft);
    expect(aboleth(draft)?.art).toEqual({ kind: 'vault', path: 'Art/Mine.png' });
    const second = await save(vault, draft, pictures().draw, 'with', library);
    expect([second.failed, library.updated, library.removed]).toEqual([0, [{ id: 't1', change: { image: 'png mine' } }], []]);
    expect(propertiesOf(vault.files.get(ABOLETH)).image).toBe('Atlas/tokens/Aboleth 1.png');
  });

  it('keeps the art it has while the note names a picture the vault does not have, and takes the picture once it is there', async () => {
    const vault = memoryVault();
    const first = await save(vault, book(WITH_ART), pictures().draw);
    await vault.patchProperties(ABOLETH, { image: 'Art/Mine.png' }, []);
    const typing = await adopted(vault, first.draft);
    expect(aboleth(typing)?.art).toEqual(aboleth(first.draft)?.art);
    vault.pictures.set('Art/Mine.png', bytesOf('png mine'));
    expect(aboleth(await adopted(vault, typing))?.art).toEqual({ kind: 'vault', path: 'Art/Mine.png' });
  });

  it('keeps the library token of a statblock whose picture the user took out, in its note or in the book', async () => {
    const vault = memoryVault();
    const library = tokenLibrary();
    const first = await save(vault, book({ type: 'chooseCollection', collectionId: 'c1' }, WITH_ART), pictures().draw, 'with', library);
    await vault.patchProperties(ABOLETH, {}, ['image']);
    const draft = await adopted(vault, first.draft);
    expect(aboleth(draft)?.art).toBeNull();
    const second = await save(vault, draft, pictures().draw, 'with', library);
    expect([second.failed, library.removed, library.updated, second.draft.library.map((token) => token.tokenId)]).toEqual([0, [], [], ['t1']]);
    expect(propertiesOf(vault.files.get(ABOLETH))).not.toHaveProperty('image');
    const inBook = await save(vault, draftReducer(first.draft, { type: 'setArt', id: 'statblock-1', art: null }), pictures().draw, 'with', library);
    expect([library.removed, inBook.draft.library.map((token) => token.tokenId)]).toEqual([[], ['t1']]);
  });

  it('takes nothing from a note as a save wrote it, one gone, or one whose properties cannot be read', async () => {
    const vault = memoryVault();
    const first = await save(vault, book(), pictures().draw);
    expect(await adopted(vault, first.draft)).toBe(first.draft);
    edit(vault, ABOLETH, (text) => text.replace('hp: 150', 'hp: [7'));
    vault.files.delete('Bestiary/Goblin.md');
    expect(await adopted(vault, first.draft)).toBe(first.draft);
  });

  it('takes neither the statblock\'s markers nor reserved keys as values', async () => {
    const vault = memoryVault();
    const first = await save(vault, book(), pictures().draw);
    edit(vault, ABOLETH, (text) => text.replace('atlas-template: builtin:5e-2024-monster', 'atlas-template: ships').replace('\n---\n', '\ntags:\n  - aberration\n---\n'));
    const draft = await adopted(vault, first.draft);
    expect(aboleth(draft)?.fields).toEqual(aboleth(first.draft)?.fields);
  });

  it('of a record written before it kept a base, takes the values of a note the user changed and none of one as written', async () => {
    const vault = memoryVault();
    const first = await save(vault, book(), pictures().draw);
    const older = draftReducer({ ...first.draft, saved: first.draft.saved.map(({ base: _base, ...file }) => file) }, { type: 'setField', id: 'statblock-3', key: 'hp', value: 8 });
    edit(vault, ABOLETH, (text) => `${text.replace('hp: 150', 'hp: 7')}My own lines.\n`);
    const draft = await adopted(vault, older);
    expect([aboleth(draft)?.fields.hp, draft.statblocks.find((statblock) => statblock.id === 'statblock-3')?.fields.hp]).toEqual([7, 8]);
    expect(draft.saved.every((file) => file.base !== undefined)).toBe(true);
  });
});

describe('a book that reads its notes back', () => {
  it('reads them before it saves, so the save writes nothing over what the user changed, and counts as saved', async () => {
    const vault = memoryVault();
    const first = await save(vault, book(), pictures().draw);
    edit(vault, ABOLETH, (text) => `${text.replace('hp: 150', 'hp: 7')}My own lines.\n`);
    const { book: scan, store } = bookOver(first.draft, {}, vault);
    await scan.save();
    const { draft, summary } = store.getState();
    expect([propertiesOf(vault.files.get(ABOLETH)).hp, draft && aboleth(draft)?.fields.hp, summary?.conflicts, draft && saveStateOf(draft)]).toEqual([7, 7, 0, 'saved']);
    const files = new Map(vault.files);
    scan.reopen();
    await scan.save();
    expect([vault.files, store.getState().draft?.saved]).toEqual([files, draft?.saved]);
  });

  it('reads a note the user changed while a save ran once the save has ended', async () => {
    const vault = memoryVault();
    const first = await save(vault, book(), pictures().draw);
    const drawing = gate();
    const asked = vi.fn();
    const { book: scan, store } = bookOver(draftReducer(first.draft, WITH_ART), {
      picture: async () => {
        asked();
        await drawing.wait;
        return bytesOf('png');
      },
    }, vault);
    const saving = scan.save();
    await vi.waitFor(() => expect(asked).toHaveBeenCalled());
    edit(vault, ABOLETH, (text) => text.replace('hp: 150', 'hp: 7'));
    await scan.readVault();
    const during = store.getState().draft;
    expect(during && aboleth(during)?.fields.hp).toBe(150);
    drawing.open();
    await saving;
    const after = store.getState().draft;
    expect([after && aboleth(after)?.fields.hp, propertiesOf(vault.files.get(ABOLETH)).hp]).toEqual([7, 7]);
  });

  it('keeps saying what the last undo did when it takes in what the vault holds', async () => {
    const vault = memoryVault();
    const first = await save(vault, book(), pictures().draw);
    const { book: scan, store } = bookOver(first.draft, {}, vault);
    store.setState({ undone: { removed: [], restored: [], kept: [], tokens: 0 } });
    edit(vault, ABOLETH, (text) => text.replace('hp: 150', 'hp: 7'));
    await scan.readVault();
    const { draft, undone } = store.getState();
    expect([draft && aboleth(draft)?.fields.hp, undone]).toEqual([7, { removed: [], restored: [], kept: [], tokens: 0 }]);
  });
});

describe('a scan extraction\'s book and the vault', () => {
  it('reads back a note its save wrote once the user changes it in the vault, and no other', async () => {
    const { extraction, vault } = makeExtraction([fiveE(1, 'Aboleth'), fiveE(3, 'Goblin')], 8);
    extraction.goOn();
    await settled(extraction, (state) => state.step === 'book');
    extraction.book.edit({ type: 'tickAll', included: true });
    await extraction.book.save();
    const before = extraction.store.getState().draft;
    vault.change('Elsewhere.md', '---\nhp: 1\n---\n');
    const path = 'Deep Dwellers/Aboleth.md';
    vault.change(path, (vault.files.get(path) ?? '').replace('hp: 150', 'hp: 7'));
    expect(extraction.store.getState().draft).toBe(before);
    await vi.waitFor(() => expect(extraction.store.getState().draft?.statblocks[0]?.fields.hp).toBe(7), { timeout: 3000 });
    extraction.dispose();
  });

  it('reads the vault when it opens on the book\'s draft', async () => {
    const vault = memoryVault();
    const first = await save(vault, book(), pictures().draw);
    edit(vault, ABOLETH, (text) => text.replace('hp: 150', 'hp: 7'));
    const { extraction } = makeExtraction([], 8, { files: Object.fromEntries(vault.files), draft: first.draft });
    await vi.waitFor(() => expect(extraction.store.getState().draft?.statblocks[0]?.fields.hp).toBe(7));
    extraction.dispose();
  });
});
