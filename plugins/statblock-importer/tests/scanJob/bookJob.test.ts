import { beforeAll, describe, expect, it, vi } from 'vitest';
import { plainDoubt } from '../../src/scanJob/doubtKind';
import type { BoxReading } from '../../src/scanJob/reading/statblockReader';
import { atlasWith, fiveE, tokenLibrary } from './scanFixtures';
import { makeExtraction, settled, type BoxAnswer } from './scanJobFixtures';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

describe('a scan extraction\'s book', () => {
  const book = [fiveE(1, 'Aboleth', {}, ['CHA:doubtful']), fiveE(3, 'Goblin'), fiveE(5, 'Ogre', {}, ['hp-unchecked', 'name-unverified'])];

  it('reads a box drawn by hand as a statblock, shows the box while it is read, and adds what it read to the book', async () => {
    let answer = (_reading: BoxReading): void => undefined;
    const asked: [number, readonly number[]][] = [];
    const box: BoxAnswer = (page, rect) => {
      asked.push([page, rect]);
      return new Promise((resolve) => {
        answer = resolve;
      });
    };
    const { extraction } = makeExtraction(book, 8, { box });
    extraction.start({ kind: 'template', templateId: 'builtin:5e-2024-monster' });
    await settled(extraction, (state) => state.step === 'book');
    const adding = extraction.book.addStatblock({ page: 3, rect: [300, 60, 560, 500] });
    expect(extraction.store.getState().adding).toMatchObject([{ page: 3, rect: [300, 60, 560, 500] }]);
    await vi.waitFor(() => expect(asked).toEqual([[3, [300, 60, 560, 500]]]));
    answer({ fields: { name: 'Gnoll', ac: 15 }, doubts: [] });
    await adding;
    const state = extraction.store.getState();
    expect(state.adding).toEqual([]);
    expect(state.draft?.statblocks.map((statblock) => statblock.fields.name)).toEqual(['Aboleth', 'Goblin', 'Gnoll', 'Ogre']);
    expect(state.draft?.statblocks[2]).toMatchObject({ id: 'added-1', included: true, doubts: [plainDoubt('added-by-hand')] });
  });

  it('adds a drawn box it could not read with nothing filled in, and nothing once the extraction is gone', async () => {
    const { extraction } = makeExtraction(book, 8, { box: () => Promise.reject(new Error('The recogniser failed.')) });
    extraction.start({ kind: 'template', templateId: 'builtin:5e-2024-monster' });
    await settled(extraction, (state) => state.step === 'book');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await extraction.book.addStatblock({ page: 6, rect: [36, 72, 300, 400] });
    expect(extraction.store.getState().draft?.statblocks.at(-1)).toMatchObject({ page: 6, fields: {}, doubts: [plainDoubt('added-by-hand'), plainDoubt('box-unread')] });
    const closed = makeExtraction(book, 8, { box: () => new Promise(() => undefined) });
    closed.extraction.start({ kind: 'template', templateId: 'builtin:5e-2024-monster' });
    await settled(closed.extraction, (state) => state.step === 'book');
    const adding = closed.extraction.book.addStatblock({ page: 6, rect: [36, 72, 300, 400] });
    closed.extraction.dispose();
    await adding;
    expect(closed.extraction.store.getState().draft?.statblocks).toHaveLength(3);
  });

  it('saves art into Atlas\'s collection, names it on the saved screen, and takes the tokens back with the notes', async () => {
    const tokens = tokenLibrary([{ id: 'c1', name: 'Monsters' }, { id: 'c2', name: 'Deep dwellers' }]);
    const { extraction, vault } = makeExtraction(book, 8, { atlas: atlasWith({ tokens }) });
    extraction.start({ kind: 'template', templateId: 'builtin:5e-2024-monster' });
    await settled(extraction, (state) => state.step === 'book');
    extraction.book.edit({ type: 'chooseCollection', collectionId: 'c2' });
    extraction.book.edit({ type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: { page: 1, rect: [300, 80, 400, 180] } } });
    extraction.book.edit({ type: 'addToken', name: 'Cave bat', crop: { page: 2, rect: [0, 0, 64, 64] } });
    await extraction.book.save();
    const saved = extraction.store.getState();
    expect(saved.saving).toEqual({ kind: 'idle' });
    expect(saved.summary).toEqual({ statblocks: 3, pictures: 0, tokens: 0, folder: 'Deep Dwellers', library: { tokens: 2, collection: 'Deep dwellers' }, patched: 0, conflicts: 0, keptPictures: 0 });
    expect(tokens.made.map((token) => [token.collectionId, token.name, token.statblockPath])).toEqual([['c2', 'Aboleth', 'Deep Dwellers/Aboleth.md'], ['c2', 'Cave bat', undefined]]);
    expect(vault.files.get('Deep Dwellers/Aboleth.md')).toContain('image: Atlas/tokens/Aboleth 1.png');
    await extraction.book.undo();
    const undone = extraction.store.getState();
    expect(tokens.removed).toEqual([['t1', 't2']]);
    expect(undone.undone?.tokens).toBe(2);
    expect(undone.draft?.library).toEqual([]);
    expect([...vault.files.keys()]).toEqual([]);
  });

  it('counts on the saved screen only what this import made: a token imported alone after the notes is one token and no statblock', async () => {
    const tokens = tokenLibrary([{ id: 'c2', name: 'Deep dwellers' }]);
    const { extraction } = makeExtraction(book, 8, { atlas: atlasWith({ tokens }) });
    extraction.start({ kind: 'template', templateId: 'builtin:5e-2024-monster' });
    await settled(extraction, (state) => state.step === 'book');
    extraction.book.edit({ type: 'chooseCollection', collectionId: 'c2' });
    extraction.book.edit({ type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: { page: 1, rect: [300, 80, 400, 180] } } });
    await extraction.book.save();
    expect(extraction.store.getState().summary).toMatchObject({ statblocks: 3, library: { tokens: 1, collection: 'Deep dwellers' } });

    extraction.book.reopen();
    extraction.book.edit({ type: 'addToken', name: 'Cave bat', crop: { page: 2, rect: [0, 0, 64, 64] } });
    extraction.book.edit({ type: 'chooseScope', scope: 'tokens' });
    await extraction.book.save();
    expect(extraction.store.getState().summary).toEqual({ statblocks: 0, pictures: 0, tokens: 0, folder: 'Deep Dwellers', library: { tokens: 1, collection: 'Deep dwellers' }, patched: 0, conflicts: 0, keptPictures: 0 });
    expect(tokens.made.map((token) => token.name)).toEqual(['Aboleth', 'Cave bat']);
  });
});
