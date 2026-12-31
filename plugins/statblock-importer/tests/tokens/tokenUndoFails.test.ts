// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { mountPanel } from './tokensPanel';
import { draw, importInto, shelf, tiedIds } from './tokenWork';

afterEach(() => {
  vi.restoreAllMocks();
});

const undoButton = (root: ParentNode): HTMLButtonElement | undefined => [...root.querySelectorAll('button')].filter((button) => button.textContent === t('undo.confirm')).at(-1);

describe('Undo import with the token tool', () => {
  it('says when Atlas could not take the tokens out, keeps the import to undo, and undoes it when asked again, saying so in words of tokens', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const books = shelf();
    const book = await books.open('a');
    draw(book.work, 'Token 1');
    await importInto(book.work, 'c1');
    const [id] = tiedIds(book.work);
    const panel = mountPanel({ job: book.job, vault: { app: books.app } });
    await panel.settle();
    panel.click(panel.host.querySelector('.asi-reader-tools button'));
    await panel.settle();
    panel.click(undoButton(panel.host));
    await panel.settle();
    books.atlas.failRemove(1);
    const sent = books.atlas.calls.length;
    const dialog = (): Element => document.body.querySelector('.asi-scan-undo')?.closest('[role="dialog"]') ?? document.body;
    panel.click(undoButton(dialog()));
    await panel.settle();
    const alert = document.body.querySelector('.asi-scan-undo [role="alert"]')?.textContent ?? '';
    expect([alert, books.atlas.calls.slice(sent).filter((call) => !call.startsWith('list')), book.work.store.getState().lastImport !== null, books.atlas.held.has(id ?? '')]).toEqual([t('undo.failed', { message: 'Atlas could not take the tokens out.' }), [`remove ${id}`], true, true]);

    // Put away and opened again, the dialog asks anew, without the error of the try before.
    panel.click([...dialog().querySelectorAll('button')].find((button) => button.textContent === t('undo.cancel')));
    await vi.waitFor(() => expect(document.body.querySelector('.asi-scan-undo')).toBeNull());
    panel.click(undoButton(panel.host));
    await panel.settle();
    expect(document.body.querySelector('.asi-scan-undo [role="alert"]')).toBeNull();
    panel.click(undoButton(dialog()));
    await vi.waitFor(() => expect(books.atlas.held.has(id ?? '')).toBe(false));
    await vi.waitFor(() => expect(document.body.querySelector('.asi-scan-undo')).toBeNull());
    expect(book.work.store.getState().lastImport).toBeNull();
    expect(panel.host.querySelector('.asi-book-status')?.textContent).toBe([t('tokens.undone'), t('book.undoneTokens', { count: 1 })].join(' '));
    panel.unmount();
    await book.sessions.dispose();
  });
});
