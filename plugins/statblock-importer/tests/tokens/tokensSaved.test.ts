// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { mountPanel } from './tokensPanel';
import { openTokenBook } from './tokenBookRig';

afterEach(() => {
  vi.restoreAllMocks();
});

const texts = (root: ParentNode | null | undefined, selector: string): string[] => [...root?.querySelectorAll(selector) ?? []].map((each) => each.getAttribute('aria-label') ?? each.textContent ?? '');

describe('the token panel after an import', () => {
  it('says what was made and where in the list\'s place, shows the book\'s tokens with those past three rows counted, and has Done at its foot where Import stood, Undo import before it, and tells it to a screen reader', async () => {
    const rig = await openTokenBook();
    const panel = mountPanel(rig);
    await panel.settle();
    panel.click(panel.host.querySelector('.asi-reader-tools button'));
    await panel.settle();
    const work = rig.job.tokens;
    if (!work) throw new Error('no token work');
    act(() => {
      for (let at = 0; at < 14; at++) work.book.edit({ type: 'addToken', crop: { page: at % 4, rect: [10, 10, 90, 90] }, name: `Token ${at + 1}` });
    });
    await panel.settle();
    // The region that tells the result stands before it: one shown with its text is not read.
    expect(texts(panel.host, '[role="status"].asi-visually-hidden')).toEqual(['']);
    panel.click(panel.host.querySelector('.asi-book-bar__import button'));
    await panel.settle();
    const dialog = document.body.querySelector('.asi-book-save-dialog');
    panel.click([...dialog?.querySelectorAll('button') ?? []].find((each) => each.textContent === t('book.import')));
    await vi.waitFor(() => expect(rig.library.made).toHaveLength(14));
    await panel.settle();
    const side = panel.host.querySelector('.asi-token-side');
    const result = side?.querySelector('.asi-tokens-saved');
    const imported = rig.library.made.length;
    expect({
      title: texts(result, 'h2'),
      pictures: result?.querySelectorAll('.asi-tokens-saved__pictures canvas').length,
      more: texts(result, '.asi-tokens-saved__more'),
      foot: texts(side, '.asi-token-foot button'),
      list: side?.querySelector('.asi-token-list, .asi-book-bar__import') ?? null,
      told: texts(panel.host, '[role="status"].asi-visually-hidden'),
      hint: texts(panel.host, '.asi-book-status').includes(t('book.tokenHint')),
    }).toEqual({
      title: [t('book.saved.tokensTitle', { count: imported })],
      pictures: 11,
      more: [t('tokens.saved.more', { count: 3 })],
      foot: [t('undo.confirm'), t('tokens.saved.done')],
      list: null,
      told: [t('book.saved.tokensTitle', { count: 14 })],
      hint: false,
    });
    expect(imported).toBe(14);

    panel.click([...side?.querySelectorAll('button') ?? []].find((each) => each.textContent === t('tokens.saved.done')));
    await panel.settle();
    expect([rig.job.tokens?.store.getState().step, panel.host.querySelector('.asi-token-side .asi-token-list') !== null, panel.host.querySelector('.asi-token-side .asi-book-bar__import') !== null]).toEqual(['book', true, true]);

    // With everything imported Import does nothing and says why; asked for again, a token that is as it was skips the progress card and tells the end notice directly.
    const sawProgress: boolean[] = [];
    const unsub = work.store.subscribe((state) => { if (state.saving.kind === 'saving') sawProgress.push(true); });
    const importButton = (): HTMLElement | null => panel.host.querySelector('.asi-book-bar__import button');
    panel.click(importButton());
    expect([importButton()?.getAttribute('aria-disabled'), work.store.getState().step]).toEqual(['true', 'book']);
    act(() => work.book.edit({ type: 'again', kind: 'token', id: work.store.getState().draft?.tokens[0]?.id ?? '' }));
    await panel.settle();
    panel.click(importButton());
    await vi.waitFor(() => expect(work.store.getState().step).toBe('saved'));
    unsub();
    await panel.settle();
    expect([sawProgress, texts(panel.host.querySelector('.asi-tokens-saved'), 'h2, p'), texts(panel.host, '[role="status"].asi-visually-hidden')]).toEqual([
      [], [t('book.saved.nothing')], [t('book.saved.nothing')],
    ]);

    // Two new tokens are all the next import tells of: those imported before are no part of it.
    panel.click([...panel.host.querySelectorAll('.asi-token-side button')].find((each) => each.textContent === t('tokens.saved.done')));
    await panel.settle();
    act(() => {
      work.book.edit({ type: 'addToken', crop: { page: 0, rect: [110, 10, 190, 90] }, name: 'New 1' });
      work.book.edit({ type: 'addToken', crop: { page: 1, rect: [110, 10, 190, 90] }, name: 'New 2' });
    });
    await panel.settle();
    panel.click(panel.host.querySelector('.asi-book-bar__import button'));
    await vi.waitFor(() => expect(rig.library.made).toHaveLength(16));
    await panel.settle();
    expect(texts(panel.host.querySelector('.asi-tokens-saved'), 'h2, p')).toEqual([
      t('book.saved.tokensTitle', { count: 2 }),
      t('book.saved.collection', { count: 2, collection: 'Monsters' }),
    ]);

    panel.unmount();
    await rig.sessions.dispose();
  });
});
