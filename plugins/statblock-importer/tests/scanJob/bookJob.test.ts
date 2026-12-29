import { beforeAll, describe, expect, it, vi } from 'vitest';
import { plainDoubt } from '../../src/scanJob/doubtKind';
import type { BoxReading } from '../../src/scanJob/reading/statblockReader';
import { atlasWith, fiveE, tokenLibrary } from './scanFixtures';
import { makeExtraction, settled, type BoxAnswer } from './scanJobFixtures';
import { standInCanvas } from '../support/letterCanvas';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
  standInCanvas();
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
    extraction.goOn();
    await settled(extraction, (state) => state.step === 'book');
    const id = extraction.frames.box({ page: 3, rect: [320, 60, 560, 500] });
    // There at once, to be shown and worked on while its box is read.
    expect(extraction.store.getState().draft?.statblocks.find((statblock) => statblock.id === id)).toMatchObject({ included: true, fields: {}, doubts: [plainDoubt('box-not-read')] });
    expect(extraction.store.getState().adding).toMatchObject([{ page: 3, rect: [320, 60, 560, 500] }]);
    await vi.waitFor(() => expect(asked).toEqual([[3, [320, 60, 560, 500]]]));
    answer({ fields: { name: 'Gnoll', ac: 15 }, doubts: [] });
    const state = await settled(extraction, (each) => each.adding.length === 0);
    expect(state.adding).toEqual([]);
    expect(state.draft?.statblocks.map((statblock) => statblock.fields.name)).toEqual(['Aboleth', 'Goblin', 'Gnoll', 'Ogre']);
    expect(state.draft?.statblocks[2]).toMatchObject({ id: 'at-4-320-60', included: true, doubts: [plainDoubt('added-by-hand')] });
  });

  it('says of a drawn box it could not read that nothing was, and of one the extraction went before it was read that it is not', async () => {
    const { extraction } = makeExtraction(book, 8, { box: () => Promise.reject(new Error('The recogniser failed.')) });
    extraction.goOn();
    await settled(extraction, (state) => state.step === 'book');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    extraction.frames.box({ page: 6, rect: [36, 72, 300, 400] });
    expect((await settled(extraction, (state) => state.adding.length === 0)).draft?.statblocks.at(-1)).toMatchObject({ page: 6, fields: {}, doubts: [plainDoubt('added-by-hand'), plainDoubt('box-unread')] });
    const closed = makeExtraction(book, 8, { box: () => new Promise(() => undefined) });
    closed.extraction.goOn();
    await settled(closed.extraction, (state) => state.step === 'book');
    closed.extraction.frames.box({ page: 6, rect: [36, 72, 300, 400] });
    closed.extraction.dispose();
    expect((await settled(closed.extraction, (state) => state.adding.length === 0)).draft?.statblocks.at(-1)).toMatchObject({ page: 6, fields: {}, doubts: [plainDoubt('box-not-read')] });
  });

  it('saves every statblock with a token into Atlas\'s collection, of its art or else of its initials, says so on the saved screen, and takes the tokens back with the notes', async () => {
    const tokens = tokenLibrary([{ id: 'c1', name: 'Monsters' }, { id: 'c2', name: 'Deep dwellers' }]);
    const { extraction, vault } = makeExtraction(book, 8, { atlas: atlasWith({ tokens }) });
    extraction.goOn();
    await settled(extraction, (state) => state.step === 'book');
    extraction.book.edit({ type: 'tickAll', included: true });
    extraction.book.edit({ type: 'chooseCollection', collectionId: 'c2' });
    extraction.book.edit({ type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: { page: 1, rect: [300, 80, 400, 180] } } });
    extraction.book.edit({ type: 'addToken', name: 'Cave bat', crop: { page: 2, rect: [0, 0, 64, 64] } });
    await extraction.book.save();
    const saved = extraction.store.getState();
    expect(saved.saving).toEqual({ kind: 'idle' });
    expect(saved.summary).toEqual({ statblocks: 3, notes: ['Aboleth', 'Goblin', 'Ogre'].map((name) => ({ name, path: `Deep Dwellers/${name}.md`, token: true })), pictures: 0, tokens: 0, folder: 'Deep Dwellers', library: { tokens: 4, collection: 'Deep dwellers' }, leftOut: [], withoutArt: 0, patched: 0, conflicts: 0, keptPictures: 0 });
    // Several are made at once, in whatever order their pictures are drawn.
    expect(tokens.made.map((token) => [token.collectionId, token.name, token.statblockPath]).sort()).toEqual([['c2', 'Aboleth', 'Deep Dwellers/Aboleth.md'], ['c2', 'Cave bat', undefined], ['c2', 'Goblin', 'Deep Dwellers/Goblin.md'], ['c2', 'Ogre', 'Deep Dwellers/Ogre.md']]);
    expect(vault.files.get('Deep Dwellers/Aboleth.md')).toMatch(/image: Atlas\/tokens\/Aboleth \d\.png/);
    await extraction.book.undo();
    const undone = extraction.store.getState();
    expect(tokens.removed.map((ids) => [...ids].sort())).toEqual([['t1', 't2', 't3', 't4']]);
    expect(undone.undone?.tokens).toBe(4);
    expect(undone.draft?.library).toEqual([]);
    expect([...vault.files.keys()]).toEqual([]);
  });

  it('counts on the saved screen only what this import made: a token imported alone after the notes is one token and no statblock', async () => {
    const tokens = tokenLibrary([{ id: 'c2', name: 'Deep dwellers' }]);
    const { extraction } = makeExtraction(book, 8, { atlas: atlasWith({ tokens }) });
    extraction.goOn();
    await settled(extraction, (state) => state.step === 'book');
    extraction.book.edit({ type: 'tickAll', included: true });
    extraction.book.edit({ type: 'chooseInitials', on: false });
    extraction.book.edit({ type: 'chooseCollection', collectionId: 'c2' });
    extraction.book.edit({ type: 'setArt', id: 'statblock-1', art: { kind: 'crop', crop: { page: 1, rect: [300, 80, 400, 180] } } });
    await extraction.book.save();
    expect(extraction.store.getState().summary).toMatchObject({ statblocks: 3, library: { tokens: 1, collection: 'Deep dwellers' } });

    extraction.book.reopen();
    extraction.book.edit({ type: 'addToken', name: 'Cave bat', crop: { page: 2, rect: [0, 0, 64, 64] } });
    extraction.book.edit({ type: 'chooseScope', scope: 'tokens' });
    await extraction.book.save();
    expect(extraction.store.getState().summary).toEqual({ statblocks: 0, notes: [], pictures: 0, tokens: 0, folder: 'Deep Dwellers', library: { tokens: 1, collection: 'Deep dwellers' }, leftOut: [], withoutArt: 0, patched: 0, conflicts: 0, keptPictures: 0 });
    expect(tokens.made.map((token) => token.name)).toEqual(['Aboleth', 'Cave bat']);
  });
});
