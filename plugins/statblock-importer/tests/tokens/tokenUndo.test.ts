// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { mountPanel } from './tokensPanel';
import { draw, importInto, shelf, tiedIds, tokenNamed } from './tokenWork';

afterEach(() => {
  vi.restoreAllMocks();
});

const undoButton = (root: ParentNode): HTMLButtonElement | undefined => [...root.querySelectorAll('button')].filter((button) => button.textContent === t('undo.confirm')).at(-1);

describe('Undo import of tokens imported again', () => {
  it('takes out only the tokens the import made, and leaves one it changed as it is in Atlas, the user\'s picture and name with it, saying so', async () => {
    const books = shelf();
    const book = await books.open('a');
    const { work } = book;
    draw(work, 'Token 1');
    await importInto(work, 'c1');
    const [changed] = tiedIds(work);
    work.book.edit({ type: 'moveToken', id: tokenNamed(work, 'Token 1'), rect: [200, 40, 350, 190] });
    draw(work, 'Token 2');
    await work.book.save();
    const [, made] = tiedIds(work);
    books.atlas.repaint(changed ?? '', 'painted in Atlas');
    books.atlas.rename(changed ?? '', 'Grim');
    const sent = books.atlas.calls.length;

    const panel = mountPanel({ job: book.job, vault: { app: books.app } });
    await panel.settle();
    panel.click(panel.host.querySelector('.asi-reader-tools button'));
    await panel.settle();
    panel.click(undoButton(panel.host));
    await panel.settle();
    const dialog = document.body.querySelector('.asi-scan-undo');
    expect([...dialog?.querySelectorAll('p:not(.asi-muted)') ?? []].map((line) => line.textContent)).toEqual([t('book.undo.tokens', { count: 1 }), t('book.undo.changedTokens', { count: 1 })]);
    panel.click(undoButton(dialog?.closest('[role="dialog"]') ?? document.body));
    await vi.waitFor(() => expect(books.atlas.held.has(made ?? '')).toBe(false));
    await panel.settle();
    expect([books.atlas.held.get(changed ?? '')?.picture, books.atlas.held.get(changed ?? '')?.name, books.atlas.calls.slice(sent).filter((call) => !call.startsWith('list'))]).toEqual(['painted in Atlas', 'Grim', [`remove ${made}`]]);
    expect([tiedIds(work), panel.host.querySelector('.asi-book-status')?.textContent]).toEqual([[changed], [t('tokens.undone'), t('book.undoneTokens', { count: 1 }), t('book.undoneKeptTokens', { count: 1 })].join(' ')]);
    // The book's record is what it last handed over: importing again sends nothing for that token.
    work.book.reopen();
    const after = books.atlas.calls.length;
    await work.book.save();
    expect([books.atlas.calls.slice(after).filter((call) => call.startsWith('update')), books.atlas.held.get(changed ?? '')?.picture]).toEqual([[], 'painted in Atlas']);
    panel.unmount();
    await book.sessions.dispose();
  });
});
