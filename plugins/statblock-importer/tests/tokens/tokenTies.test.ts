import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { draw, importInto, shelf, tiedIds, tokenNamed, tokensNow } from './tokenWork';

beforeAll(() => {
  vi.stubGlobal('window', globalThis);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a book\'s tokens in Atlas', () => {
  it('are its own, though another book in the collection has tokens of the same names, and that book\'s undo leaves them', async () => {
    const books = shelf();
    const one = await books.open('a');
    const two = await books.open('c');
    draw(one.work, 'Token 1', 'Token 2');
    await importInto(one.work, 'c1');
    const first = tiedIds(one.work);
    const firstThen = tokensNow(books.atlas, first);

    draw(two.work, 'Token 1', 'Token 2');
    await importInto(two.work, 'c1');
    expect([two.work.store.getState().saving, books.atlas.held.size, tiedIds(two.work).some((id) => first.includes(id))]).toEqual([{ kind: 'idle' }, 4, false]);
    expect(tokensNow(books.atlas, first)).toEqual(firstThen);

    await two.work.book.undo();
    expect([books.atlas.held.size, tokensNow(books.atlas, first)]).toEqual([2, firstThen]);
    await Promise.all([one.sessions.dispose(), two.sessions.dispose()]);
  });

  it('never takes a token of the user\'s own of the same name, through imports, undos and removals', async () => {
    const books = shelf();
    const mine = books.atlas.own('c1', 'Token 1');
    const kept = tokensNow(books.atlas, [mine]);
    const { work, sessions } = await books.open('a');
    draw(work, 'Token 1');
    await importInto(work, 'c1');
    const made = tiedIds(work);
    expect([work.store.getState().saving, made.length, made.includes(mine)]).toEqual([{ kind: 'idle' }, 1, false]);
    work.book.edit({ type: 'moveToken', id: tokenNamed(work, 'Token 1'), rect: [60, 60, 180, 180] });
    await work.book.save();
    await work.book.undo();
    work.book.edit({ type: 'removeToken', id: tokenNamed(work, 'Token 1') });
    await work.book.save();
    expect([tokensNow(books.atlas, [mine]), tiedIds(work).includes(mine), books.atlas.calls.filter((call) => call.includes(mine))]).toEqual([kept, false, []]);
    await sessions.dispose();
  });

  it('stay in Atlas when they are removed from the book, which knows them where a step back brings them again, and another book\'s stay as they are', async () => {
    const books = shelf();
    const one = await books.open('a');
    const two = await books.open('c');
    draw(one.work, 'Token 1', 'Token 2');
    await importInto(one.work, 'c1');
    const first = tokensNow(books.atlas, tiedIds(one.work));
    draw(two.work, 'Token 1', 'Token 2');
    await importInto(two.work, 'c1');
    const [kept, removed] = tiedIds(two.work);
    two.work.book.edit({ type: 'removeToken', id: tokenNamed(two.work, 'Token 2') });
    await two.work.book.save();
    expect([books.atlas.held.size, books.atlas.calls.filter((call) => call.startsWith('remove')), tiedIds(two.work)]).toEqual([4, [], [kept, removed]]);
    expect([tokensNow(books.atlas, tiedIds(one.work)), removed !== undefined && books.atlas.held.has(removed)]).toEqual([first, true]);
    await Promise.all([one.sessions.dispose(), two.sessions.dispose()]);
  });
});
