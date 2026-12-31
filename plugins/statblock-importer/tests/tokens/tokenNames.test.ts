// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { drawnName, mountPanel } from './tokensPanel';
import { openTokenBook } from './tokenBookRig';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a token drawn on a book', () => {
  it('is named after the book and its page, counted where a token of the book has that name, also after one was removed', async () => {
    const rig = await openTokenBook();
    const panel = mountPanel(rig);
    const { host } = panel;
    await panel.settle();
    panel.click(host.querySelector('.asi-reader-tools button'));
    await panel.settle();
    const page = (): Element | null => host.querySelector('.asi-token-layer');
    for (const x of [20, 100, 180]) {
      panel.drag(page(), [x, 20], [x + 60, 80]);
      await panel.settle();
    }
    panel.click(host.querySelectorAll(`.asi-token-cell [aria-label="${t('book.token.remove')}"]`)[1]);
    await panel.settle();
    panel.drag(page(), [20, 200], [80, 260]);
    await panel.settle();
    expect(rig.job.tokens?.store.getState().draft?.tokens.map((token) => token.name)).toEqual([drawnName(rig.job, 0), drawnName(rig.job, 0, 3), drawnName(rig.job, 0, 2)]);
    panel.unmount();
    await rig.sessions.dispose();
  });
});
