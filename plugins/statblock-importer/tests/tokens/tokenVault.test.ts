import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { draw, importInto, shelf } from './tokenWork';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('an import of tokens into Atlas\'s library', () => {
  it('makes no folder and writes no file in the vault, also when it is undone', async () => {
    const books = shelf();
    const { work, sessions } = await books.open('a');
    const folder = work.store.getState().draft?.folder ?? '';
    draw(work, 'Token 1', 'Token 2');
    await importInto(work, 'c1');
    expect([books.atlas.held.size, books.app.vault.getAbstractFileByPath(folder), [...books.vault.files.keys()]]).toEqual([2, null, []]);
    await work.book.undo();
    expect([books.app.vault.getAbstractFileByPath(folder), [...books.vault.files.keys()], books.vault.trashed]).toEqual([null, [], []]);
    await sessions.dispose();
  });
});
