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
  it('are those of the pages in view or all of the book\'s, as the switch over them says, and one off the page leads to its page', async () => {
    const rig = await openTokenBook();
    const panel = mountPanel(rig);
    const { host } = panel;
    await panel.settle();
    panel.click(host.querySelector('.asi-reader-tools button'));
    await panel.settle();
    const names = (): string[] => [...host.querySelectorAll<HTMLInputElement>('.asi-token-row input')].map((input) => input.value);
    const tabs = (): Element[] => [...host.querySelectorAll('.asi-token-tabs [role="radio"]')];
    const next = (): Element | null => host.querySelector(`[aria-label="${t('book.next')}"]`);
    expect(host.querySelector('.asi-book-strip__empty')?.textContent).toBe(t('book.strip.emptyTokensPage'));
    panel.drag(host.querySelector('.asi-token-layer'), [20, 20], [80, 80]);
    await panel.settle();
    panel.click(next());
    await panel.settle();
    expect(names()).toEqual([]);
    panel.drag(host.querySelector('.asi-token-layer'), [100, 100], [160, 160]);
    await panel.settle();
    expect(names()).toEqual([drawnName(rig.job, 1)]);
    // The book opens on its first page alone, then shows two.
    expect(tabs().map((option) => option.textContent)).toEqual([t('book.tokens.onPages'), t('book.tokens.all')]);
    panel.click(tabs()[1]);
    await panel.settle();
    expect(names()).toEqual([drawnName(rig.job, 0), drawnName(rig.job, 1)]);
    expect(host.querySelector('.asi-token-side')?.getAttribute('aria-label')).toBe(t('book.strip.allTokensLabel'));
    // The token of the page in view has no way to its page; the other's picture is that way.
    const ways = [...host.querySelectorAll('.asi-token-row')].map((row) => row.querySelector('.asi-token-row__show')?.getAttribute('aria-label') ?? null);
    expect(ways).toEqual([t('book.token.show', { page: 1 }), null]);
    panel.click(host.querySelector('.asi-token-row__show'));
    await panel.settle();
    expect([...host.querySelectorAll('.asi-token-row')].map((row) => row.querySelector('.asi-token-row__show') !== null)).toEqual([false, true]);
    panel.click(tabs()[0]);
    await panel.settle();
    expect(names()).toEqual([drawnName(rig.job, 0)]);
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
    const name = (): HTMLInputElement => host.querySelector<HTMLInputElement>('.asi-token-row input')!;
    const type = async (text: string): Promise<void> => {
      name().focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(name(), text);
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

  it('mounts only the rows near the viewport when listing many tokens in All', async () => {
    const rig = await openTokenBook();
    const panel = mountPanel(rig);
    const { host } = panel;
    await panel.settle();
    panel.click(host.querySelector('.asi-reader-tools button'));
    await panel.settle();
    const work = rig.job.open();
    act(() => {
      for (let i = 0; i < 60; i++) {
        work.book.edit({ type: 'addToken', crop: { page: i % 4, rect: [10, 10, 90, 90] }, name: `Token ${i + 1}` });
      }
    });
    await panel.settle();
    const allTab = host.querySelectorAll('.asi-token-tabs [role="radio"]')[1];
    panel.click(allTab);
    await panel.settle();
    const mounted = host.querySelectorAll('.asi-token-row').length;
    expect(mounted).toBeGreaterThan(0);
    expect(mounted).toBeLessThan(20);
    panel.unmount();
    await rig.sessions.dispose();
  });
});
