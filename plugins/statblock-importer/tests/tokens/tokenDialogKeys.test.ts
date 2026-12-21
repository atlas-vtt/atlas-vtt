// @vitest-environment jsdom
import { act } from 'react';
import { Menu } from 'obsidian';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { mountPanel } from './tokensPanel';
import { draw, importInto, shelf } from './tokenWork';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the token tool\'s keys while a dialog of its import asks', () => {
  it('turn no page under the import\'s options nor under its undo, and turn them again once each is put away', async () => {
    const books = shelf();
    const book = await books.open('a');
    draw(book.work, 'Token 1');
    const panel = mountPanel({ job: book.job, vault: { app: books.app } });
    await panel.settle();
    panel.click(panel.host.querySelector('.asi-reader-tools button'));
    await panel.settle();
    const page = (): Element | null => panel.host.querySelector('.asi-token-layer');
    expect(panel.key(page(), 'ArrowRight')).toBe(true);

    panel.click(panel.host.querySelector('.asi-book-bar__import button'));
    await panel.settle();
    const options = document.body.querySelector('.asi-book-save-dialog');
    expect([options !== null, panel.key(page(), 'ArrowRight'), panel.key(options?.querySelector('button'), ' ')]).toEqual([true, false, false]);
    panel.click([...options?.querySelectorAll('button') ?? []].find((button) => button.textContent === t('undo.cancel')));
    await vi.waitFor(() => expect(document.body.querySelector('.asi-book-save-dialog')).toBeNull());
    expect(panel.key(page(), 'ArrowRight')).toBe(true);

    await importInto(book.work, 'c1');
    await panel.settle();
    panel.click([...panel.host.querySelectorAll('button')].find((button) => button.textContent === t('tokens.saved.done')));
    await panel.settle();
    expect(panel.key(page(), 'ArrowRight')).toBe(true);
    panel.click(panel.host.querySelector(`[aria-label="${t('book.import.more')}"]`));
    const undo = (Menu as unknown as { shown: { items: { title: string; handler: (() => void) | null }[] } | null }).shown?.items.find((item) => item.title === t('book.import.undo'));
    act(() => undo?.handler?.());
    await panel.settle();
    expect([document.body.querySelector('.asi-scan-undo') !== null, panel.key(page(), 'ArrowRight')]).toEqual([true, false]);
    panel.unmount();
    await book.sessions.dispose();
  });
});
