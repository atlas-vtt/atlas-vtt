// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { drawnName, mountPanel } from './tokensPanel';
import { openTokenBook } from './tokenBookRig';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the tokens beside a book\'s pages', () => {
  it('are all of the book\'s whatever pages are in view, and one opened leads to its page', async () => {
    const rig = await openTokenBook();
    const panel = mountPanel(rig);
    const { host } = panel;
    await panel.settle();
    panel.click(host.querySelector('.asi-reader-tools button'));
    await panel.settle();
    const names = (): string[] => [...host.querySelectorAll<HTMLTextAreaElement>('.asi-token-cell__name')].map((input) => input.value);
    expect(host.querySelector('.asi-token-empty__says > span')?.textContent).toBe(t('book.strip.noTokens'));
    panel.drag(host.querySelector('.asi-token-layer'), [20, 20], [80, 80]);
    await panel.settle();
    panel.click(host.querySelector(`[aria-label="${t('book.next')}"]`));
    await panel.settle();
    panel.drag(host.querySelector('.asi-token-layer'), [100, 100], [160, 160]);
    await panel.settle();
    expect([names(), host.querySelector('.asi-token-side')?.getAttribute('aria-label')]).toEqual([[drawnName(rig.job, 0), drawnName(rig.job, 1)], t('book.strip.allTokensLabel')]);
    panel.click(host.querySelector('.asi-token-cell__open'));
    const way = (): HTMLButtonElement | null => host.querySelector<HTMLButtonElement>('.asi-back-bar button:last-of-type');
    expect([host.querySelector<HTMLTextAreaElement>('.asi-open-token__name')?.value, way()?.disabled]).toEqual([drawnName(rig.job, 0), false]);
    panel.click(way());
    await panel.settle();
    expect(way()?.disabled).toBe(true);
    panel.click(host.querySelector('.asi-back-bar__back'));
    expect([host.querySelector('.asi-open-token'), names().length]).toEqual([null, 2]);
    panel.unmount();
    await rig.sessions.dispose();
  });

  it('take a name typed where it stands: Enter keeps it and Escape puts the old one back, the keys going back to the pages and closing no book', async () => {
    const rig = await openTokenBook();
    const panel = mountPanel(rig);
    const { host } = panel;
    await panel.settle();
    panel.click(host.querySelector('.asi-reader-tools button'));
    await panel.settle();
    panel.drag(host.querySelector('.asi-token-layer'), [20, 20], [80, 80]);
    await panel.settle();
    const name = (): HTMLTextAreaElement => host.querySelector<HTMLTextAreaElement>('.asi-token-cell__name')!;
    const type = async (text: string): Promise<void> => {
      name().focus();
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(name(), text);
      name().dispatchEvent(new Event('input', { bubbles: true }));
      await panel.settle();
    };
    const key = async (pressed: string): Promise<KeyboardEvent> => {
      const event = new KeyboardEvent('keydown', { key: pressed, bubbles: true, cancelable: true });
      name().dispatchEvent(event);
      await panel.settle();
      return event;
    };
    const pages = host.querySelector('.asi-book-spread');
    await type('Owlbear');
    await key('Enter');
    expect([name().value, host.ownerDocument.activeElement === pages]).toEqual(['Owlbear', true]);
    await type('Owlbe');
    const escape = await key('Escape');
    expect([name().value, escape.defaultPrevented, host.ownerDocument.activeElement === pages]).toEqual(['Owlbear', true, true]);
    panel.unmount();
    await rig.sessions.dispose();
  });

  it('mounts only the cells near the viewport of many tokens', async () => {
    const rig = await openTokenBook();
    const panel = mountPanel(rig);
    const { host } = panel;
    await panel.settle();
    panel.click(host.querySelector('.asi-reader-tools button'));
    await panel.settle();
    const work = rig.job.open();
    act(() => {
      for (let i = 0; i < 600; i++) {
        work.book.edit({ type: 'addToken', crop: { page: i % 4, rect: [10, 10, 90, 90] }, name: `Token ${i + 1}` });
      }
    });
    await panel.settle();
    const mounted = host.querySelectorAll('.asi-token-cell').length;
    expect(mounted).toBeGreaterThan(0);
    expect(mounted).toBeLessThan(300);
    panel.unmount();
    await rig.sessions.dispose();
  });
});
