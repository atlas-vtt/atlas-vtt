import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { framed } from './atlasTokens';
import { squarePicture } from './tokenBookRig';
import { draw, importInto, shelf, tiedIds, tokenNamed } from './tokenWork';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a token the user renamed in Atlas', () => {
  it('keeps the user\'s name through an import that only moved its square, and gets the new picture', async () => {
    const books = shelf();
    const { work, sessions } = await books.open('a');
    draw(work, 'Token 1');
    await importInto(work, 'c1');
    const [id] = tiedIds(work);
    books.atlas.rename(id ?? '', 'Grim');
    const moved = { page: 2, rect: [300.5, 40.25, 450.5, 190.25] as const };
    work.book.edit({ type: 'moveToken', id: tokenNamed(work, 'Token 1'), rect: [...moved.rect] });
    await work.book.save();
    expect([books.atlas.held.get(id ?? '')?.name, books.atlas.held.get(id ?? '')?.picture]).toEqual(['Grim', framed(squarePicture({ page: 2, rect: [...moved.rect] }))]);
    await sessions.dispose();
  });
});
