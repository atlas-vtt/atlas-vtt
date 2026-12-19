import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { DraftAction } from '../../src/scanJob/book/draftReducer';
import { book } from '../scanJob/bookSaveSupport';
import { bookOver, type BookOver } from '../scanJob/scanBookSupport';
import { memoryVault, type MemoryVault } from '../scanJob/scanFixtures';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

const ABOLETH = 'Bestiary/Aboleth.md';
const GOBLIN = 'Bestiary/Goblin.md';
const OGRE = 'Bestiary/Ogre.md';
const TOGGLE_OGRE: DraftAction = { type: 'toggle', id: 'statblock-5' };
const GOBLIN_HP: DraftAction = { type: 'setField', id: 'statblock-3', key: 'hp', value: 9 };

function notes(vault: MemoryVault): string[] {
  return [...vault.files.keys()].sort();
}

/** A book imported once, then opened again to pick more. */
async function importedOnce(...actions: DraftAction[]): Promise<BookOver> {
  const over = bookOver(book(...actions));
  await over.book.save();
  expect([over.store.getState().step, over.store.getState().lastImport]).toEqual(['saved', expect.anything()]);
  over.book.reopen();
  return over;
}

describe('the record of the last Import, which Undo import takes back', () => {
  it('stays the first Import\'s when an Import again writes nothing, and Undo takes the first one back', async () => {
    const over = await importedOnce();
    const first = over.store.getState().lastImport;
    await over.book.save();
    expect([over.store.getState().step, over.store.getState().lastImport]).toEqual(['saved', first]);
    await over.book.undo();
    expect([notes(over.vault), [...(over.store.getState().undone?.removed ?? [])].sort()]).toEqual([[], [ABOLETH, GOBLIN, OGRE]]);
  });

  it('stays the first Import\'s when an Import again is cancelled where it asks about notes it found', async () => {
    const over = await importedOnce(TOGGLE_OGRE);
    const first = over.store.getState().lastImport;
    over.vault.files.set(OGRE, '---\nstatblock: true\nname: Ogre\n---\nThe GM\'s own ogre.\n');
    over.book.edit(TOGGLE_OGRE);
    await over.book.save();
    expect(over.store.getState().saving.kind).toBe('asking');
    await over.book.answer('cancel');
    expect(over.store.getState().lastImport).toBe(first);
    await over.book.undo();
    expect(notes(over.vault)).toEqual([OGRE]);
  });

  it('is the second Import\'s once that one wrote: Undo takes back only the second, and offers nothing after', async () => {
    const over = await importedOnce();
    const goblin = over.vault.files.get(GOBLIN);
    over.book.edit(GOBLIN_HP);
    await over.book.save();
    expect(over.vault.files.get(GOBLIN)).not.toBe(goblin);
    await over.book.undo();
    expect([notes(over.vault), over.vault.files.get(GOBLIN), over.store.getState().undone?.restored]).toEqual([[ABOLETH, GOBLIN, OGRE], goblin, [GOBLIN]]);
    expect(over.store.getState().lastImport).toBeNull();
    const files = new Map(over.vault.files);
    await over.book.undo();
    expect(over.vault.files).toEqual(files);
  });

  it('is let go once an Import that stopped partway has written, so the Import before it is never undone over it', async () => {
    const vault = memoryVault();
    const over = bookOver(book(), {}, vault);
    await over.book.save();
    over.book.reopen();
    over.book.edit(GOBLIN_HP);
    over.book.edit({ type: 'setField', id: 'statblock-5', key: 'hp', value: 3 });
    const replace = vault.replace;
    vault.replace = (path, text) => (path === OGRE ? Promise.reject(new Error('The note is locked.')) : replace(path, text));
    await over.book.save();
    expect([over.store.getState().saving.kind, over.store.getState().lastImport]).toEqual(['partial', null]);
  });

  it('stays the first Import\'s when an Import fails at its first write, having written nothing', async () => {
    const over = await importedOnce();
    const first = over.store.getState().lastImport;
    over.book.edit(GOBLIN_HP);
    over.vault.replace = () => Promise.reject(new Error('The note is locked.'));
    await over.book.save();
    expect([over.store.getState().saving.kind, over.store.getState().lastImport]).toEqual(['partial', first]);
  });

  it('keeps a note changed by hand since the Import, and says so', async () => {
    const over = await importedOnce();
    const goblin = `${over.vault.files.get(GOBLIN) ?? ''}The GM's own lines.\n`;
    over.vault.files.set(GOBLIN, goblin);
    await over.book.undo();
    expect([notes(over.vault), over.vault.files.get(GOBLIN), over.store.getState().undone?.kept]).toEqual([[GOBLIN], goblin, [GOBLIN]]);
  });

  it('is not kept once the book is forgotten: added again, it offers no Undo, and the next Import asks about the notes the first one made', async () => {
    const over = await importedOnce();
    await over.book.forget();
    const again = bookOver(book(), {}, over.vault);
    expect(again.store.getState().lastImport).toBeNull();
    await again.book.undo();
    expect(notes(again.vault)).toEqual([ABOLETH, GOBLIN, OGRE]);
    await again.book.save();
    expect(again.store.getState().saving.kind).toBe('asking');
  });
});
