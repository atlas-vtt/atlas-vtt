// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { openTokenBook } from './tokenBookRig';
import { mountPanel } from './tokensPanel';

/**
 * The tokens' pictures in the list as their pages come into view and leave it: a press on a token off the pages in
 * view turns to its page, and every picture in the list stays the element it was, asking the PDF for nothing again.
 */

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('a token\'s picture in the list', () => {
  it('stays the same element, and asks the PDF for nothing, as its page comes into view and leaves it', async () => {
    const rig = await openTokenBook();
    const panel = mountPanel(rig);
    const { host } = panel;
    await panel.settle();
    panel.click(host.querySelector(`.asi-reader-tools [aria-label="${t('reader.tool.tokens')}"]`));
    await panel.settle();
    panel.drag(host.querySelector('.asi-token-layer'), [20, 20], [80, 80]);
    await panel.settle();
    panel.click(host.querySelector(`[aria-label="${t('book.next')}"]`));
    await panel.settle();
    panel.drag(host.querySelector('.asi-token-layer'), [100, 100], [160, 160]);
    await panel.settle();
    const pictures = (): Element[] => [...host.querySelectorAll('.asi-token-cell canvas')];
    const before = pictures();
    const asked = vi.spyOn(rig.job.document, 'pageImage');
    for (let round = 0; round < 3; round++) {
      panel.click(host.querySelector(`[aria-label="${t('book.previous')}"]`));
      await panel.settle();
      panel.click(host.querySelector(`[aria-label="${t('book.next')}"]`));
      await panel.settle();
    }
    const after = pictures();
    expect([before.length, after.every((canvas, at) => canvas === before[at]), asked.mock.calls.filter(([, rect]) => rect !== null).length]).toEqual([2, true, 0]);
  });
});
