// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { memoryApp, tokenLibrary } from '../scanJob/scanFixtures';
import { openBook } from './tokenBookRig';
import { mountPanel } from './tokensPanel';

/**
 * What an import made, shown in Atlas: the saved card offers the way to the asset manager's Tokens tab where Atlas has
 * an asset manager, and none where it has not.
 */

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/** A token drawn and imported with the token tool, over an Atlas with an asset manager (`withManager`); the tabs it was opened on. */
async function imported(withManager: boolean): Promise<{ readonly opened: string[]; readonly show: () => HTMLButtonElement | null }> {
  const opened: string[] = [];
  const vault = memoryApp();
  const assetManager = withManager ? { openBooks: () => opened.push('books'), openTokens: () => opened.push('tokens'), close: () => undefined } : null;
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
  const show = (): HTMLButtonElement | null => [...panel.host.querySelectorAll<HTMLButtonElement>('.asi-token-side button')].find((button) => button.textContent === t('book.saved.showTokens')) ?? null;
  return { opened, show };
}

describe('the tokens an import made', () => {
  it('are shown on the Tokens tab of Atlas\'s asset manager from the saved card', async () => {
    const book = await imported(true);
    act(() => book.show()?.click());
    expect(book.opened).toEqual(['tokens']);
  });

  it('have no way there where Atlas has no asset manager', async () => {
    const book = await imported(false);
    expect(book.show()).toBeNull();
  });
});
