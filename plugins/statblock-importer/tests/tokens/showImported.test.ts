// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { memoryApp, tokenLibrary } from '../scanJob/scanFixtures';
import { openBook } from './tokenBookRig';
import { mountPanel } from './tokensPanel';

/**
 * What an import made, shown in Atlas: the saved card offers the way to the asset manager's Tokens tab, with the tokens
 * the import made or changed selected, where Atlas has an asset manager, and none where it has not.
 */

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/** A token drawn and imported with the token tool, over an Atlas with an asset manager (`withManager`); the tabs it was opened on, with the tokens asked for. */
async function imported(withManager: boolean, editing: { close: () => void } | null = null): Promise<{ readonly opened: string[]; readonly show: () => HTMLButtonElement | null; readonly again: () => Promise<void> }> {
  const opened: string[] = [];
  const vault = memoryApp();
  const assetManager = withManager ? { openBooks: () => opened.push('books'), openTokens: (ids?: readonly string[]) => opened.push(`tokens ${ids?.join(',') ?? ''}`), close: () => undefined, ...(editing ? { editTokens: (ids: readonly string[]) => new Promise<void>((resolve) => { opened.push(`editor ${ids.join(',')}`); editing.close = resolve; }) } : {}) } : null;
  const library = tokenLibrary();
  const rig = { ...await openBook({ library, app: vault.app, assetManager }), library };
  const panel = mountPanel({ job: rig.job, vault });
  await panel.settle();
  panel.click(panel.host.querySelector(`.asi-reader-tools [aria-label="${t('reader.tool.tokens')}"]`));
  await panel.settle();
  const work = rig.job.tokens;
  if (!work) throw new Error('no token work');
  act(() => work.book.edit({ type: 'addToken', crop: { page: 0, rect: [60, 60, 200, 200] }, name: 'Barrow Wight' }));
  await panel.settle();
  panel.click(panel.host.querySelector('.asi-book-bar__import button'));
  await panel.settle();
  panel.click(document.body.querySelector<HTMLButtonElement>(`.asi-book-save-dialog [aria-label="${t('book.import')}"]`) ?? [...document.body.querySelectorAll<HTMLButtonElement>('.asi-book-save-dialog button')].find((button) => button.textContent === t('book.import')));
  await vi.waitFor(() => expect(rig.library.made).toHaveLength(1));
  await panel.settle();
  const show = (): HTMLButtonElement | null => [...panel.host.querySelectorAll<HTMLButtonElement>('.asi-token-side button')].find((button) => button.textContent === t(editing ? 'cut.editTokens' : 'book.saved.showTokens')) ?? null;
  // The token renamed and imported again, which changes it in place.
  const again = async (): Promise<void> => {
    const id = work.store.getState().draft?.tokens[0]?.id ?? '';
    act(() => work.book.edit({ type: 'renameToken', id, name: 'Wight of the Barrow' }));
    await act(async () => work.book.save());
    await panel.settle();
  };
  return { opened, show, again };
}

describe('the tokens an import made', () => {
  it('are shown selected on the Tokens tab of Atlas\'s asset manager from the saved card, after an import and after one that changed them', async () => {
    const book = await imported(true);
    act(() => book.show()?.click());
    await book.again();
    act(() => book.show()?.click());
    expect(book.opened).toEqual(['tokens t1', 'tokens t1']);
  });

  it('have no way there where Atlas has no asset manager', async () => {
    const book = await imported(false);
    expect(book.show()).toBeNull();
  });

  it('open in Atlas\'s token editor as the import ends, and again from the card once that was closed', async () => {
    const editor = { close: (): void => undefined };
    const book = await imported(true, editor);
    const atOnce = [...book.opened];
    // While it is open a press opens no second one.
    act(() => book.show()?.click());
    const during = [...book.opened];
    await act(async () => editor.close());
    act(() => book.show()?.click());
    await act(async () => editor.close());
    await book.again();
    expect([atOnce, during, book.opened]).toEqual([['editor t1'], ['editor t1'], ['editor t1', 'editor t1', 'editor t1']]);
  });
});
