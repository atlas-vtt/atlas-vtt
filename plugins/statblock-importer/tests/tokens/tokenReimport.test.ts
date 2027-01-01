// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { mountPanel } from './tokensPanel';
import { draw, importInto, shelf, tiedIds, tokenNamed, tokensNow } from './tokenWork';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a book\'s tokens imported again', () => {
  it('make a token the user deleted in Atlas again, in the collection chosen now, and change one the user moved where it lies', async () => {
    const books = shelf();
    const { work, sessions } = await books.open('a');
    draw(work, 'Token 1', 'Token 2');
    await importInto(work, 'c1');
    const [deleted, moved] = tiedIds(work);
    if (!deleted || !moved) throw new Error('The import made no tokens.');
    books.atlas.delete(deleted);
    books.atlas.move(moved, 'c2');
    work.book.edit({ type: 'again', kind: 'token', id: tokenNamed(work, 'Token 1') });
    work.book.edit({ type: 'moveToken', id: tokenNamed(work, 'Token 2'), rect: [300, 300, 420, 420] });
    await importInto(work, 'c1');
    const [made, updated] = tiedIds(work);
    expect([made !== deleted, updated, books.atlas.held.get(made ?? '')?.collectionId, books.atlas.held.get(moved)?.collectionId, books.atlas.held.size]).toEqual([true, moved, 'c1', 'c2', 2]);
    expect(work.store.getState().summary?.library).toEqual({ tokens: 2, collection: 'Monsters', updated: 1 });
    await sessions.dispose();
  });

  it('name no collection where they only changed tokens where they lie', async () => {
    const books = shelf();
    const { work, sessions } = await books.open('a');
    draw(work, 'Token 1');
    await importInto(work, 'c1');
    const [token] = tiedIds(work);
    books.atlas.move(token ?? '', 'c2');
    work.book.edit({ type: 'renameToken', id: tokenNamed(work, 'Token 1'), name: 'Gnoll' });
    await work.book.save();
    expect([work.store.getState().summary?.library, tokensNow(books.atlas, [token ?? ''])[0]?.collectionId]).toEqual([{ tokens: 1, collection: null, updated: 1 }, 'c2']);
    await sessions.dispose();
  });

  it('ask for the collection first where the one chosen is gone from Atlas', async () => {
    const books = shelf();
    const book = await books.open('a');
    draw(book.work, 'Token 1');
    await importInto(book.work, 'c1');
    books.atlas.deleteCollection('c1');
    book.work.book.reopen();
    book.work.book.edit({ type: 'again', kind: 'token', id: tokenNamed(book.work, 'Token 1') });
    const panel = mountPanel({ job: book.job, vault: { app: books.app } });
    await panel.settle();
    panel.click(panel.host.querySelector('.asi-reader-tools button'));
    await panel.settle();
    const made = books.atlas.calls.filter((call) => call.startsWith('create')).length;
    panel.click(panel.host.querySelector('.asi-book-bar__import button'));
    await panel.settle();
    expect([document.body.querySelector('.asi-book-save-dialog') !== null, books.atlas.calls.filter((call) => call.startsWith('create')).length]).toEqual([true, made]);
    expect(document.body.querySelector('.asi-book-save-dialog')?.textContent).toContain(t('book.saveDialog.collection'));
    panel.unmount();
    await book.sessions.dispose();
  });
});
