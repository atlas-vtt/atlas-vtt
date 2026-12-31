import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { undoPreview } from '../../src/scanJob/book/importUndo';
import { draw, importInto, shelf, tokenNamed } from './tokenWork';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('an import that failed halfway, tried again into another collection', () => {
  it('says where each token went, and its undo takes out both tokens it made', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const books = shelf();
    const { work, sessions } = await books.open('a');
    draw(work, 'Token 1', 'Token 2');
    books.atlas.refuseCreate('Token 2');
    await importInto(work, 'c1');
    expect([work.store.getState().saving.kind, work.store.getState().summary]).toEqual(['partial', null]);

    work.book.edit({ type: 'renameToken', id: tokenNamed(work, 'Token 2'), name: 'Gnoll' });
    await importInto(work, 'c2');
    const held = [...books.atlas.held.values()].map((token) => [token.name, token.collectionId]);
    expect(held).toEqual([['Token 1', 'c1'], ['Gnoll', 'c2']]);
    expect(work.store.getState().summary?.library).toEqual({ tokens: 2, collection: 'Deep dwellers', elsewhere: [{ collection: 'Monsters', tokens: 1 }] });
    const lastImport = work.store.getState().lastImport;
    expect(lastImport && undoPreview(lastImport, { saved: [], library: [] }).tokens).toBe(2);

    await work.book.undo();
    expect([books.atlas.held.size, work.store.getState().undone?.tokens]).toEqual([0, 2]);
    await sessions.dispose();
  });
});
