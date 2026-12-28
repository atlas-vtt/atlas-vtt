// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { announcePatch, announceUpdates } from '../../../src/app/updates/updateNotice';

afterEach(() => { document.body.replaceChildren(); });

const notices = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.notice')];
const button = (name: string): HTMLButtonElement => [...document.querySelectorAll('button')].find((each) => (each.textContent || each.getAttribute('aria-label')) === name)!;

describe('the update notice', () => {
  it('names the one part that waits, with its icon, and hands Install to Obsidian', () => {
    const install = vi.fn();
    const acted = vi.fn();
    announceUpdates([{ name: 'Books', version: '0.2.0', icon: 'data:image/png;base64,AA' }], { install, whatsNew: vi.fn() }, acted);
    expect(notices()).toHaveLength(1);
    expect(document.querySelector('.atlas-update-notice__title')!.textContent).toBe('Update available');
    expect(document.querySelector('.atlas-update-notice__text')!.textContent).toBe('Books 0.2.0 is ready to install.');
    expect(document.querySelector('img')!.getAttribute('src')).toBe('data:image/png;base64,AA');
    button('Install with Obsidian').click();
    button('Close').click();
    expect([install.mock.calls.length, acted.mock.calls.length]).toEqual([1, 1]);
  });

  it('gives one notice for several parts, naming them all', () => {
    const whatsNew = vi.fn();
    const acted = vi.fn();
    announceUpdates([{ name: 'Atlas VTT', version: '0.26.0', icon: null }, { name: 'Books', version: '0.2.0', icon: null }], { install: vi.fn(), whatsNew }, acted);
    expect(document.querySelector('.atlas-update-notice__title')!.textContent).toBe('Updates available');
    expect(document.querySelector('.atlas-update-notice__text')!.textContent).toBe('Updates for Atlas VTT and Books are ready to install.');
    button('What’s new').click();
    expect([whatsNew.mock.calls.length, acted.mock.calls.length]).toEqual([1, 1]);
  });

  it('runs nothing once it was taken away, while it still leaves the page', () => {
    const [install, acted] = [vi.fn(), vi.fn()];
    const notice = announceUpdates([{ name: 'Books', version: '0.2.0', icon: null }], { install, whatsNew: vi.fn() }, acted);
    const pressed = button('Install with Obsidian');
    notice!.hide();
    pressed.click();
    expect([install.mock.calls.length, acted.mock.calls.length]).toEqual([0, 0]);
  });

  it('says a patch is installed; What’s new and closing each tell their own', () => {
    const [whatsNew, closed] = [vi.fn(), vi.fn()];
    announcePatch([{ name: 'Atlas VTT', version: '0.25.1', icon: null }], whatsNew, closed);
    button('What’s new').click();
    button('Close').click();
    expect([whatsNew.mock.calls.length, closed.mock.calls.length]).toEqual([1, 0]);
    document.body.replaceChildren();
    const acted = vi.fn();
    announcePatch([{ name: 'Atlas VTT', version: '0.25.1', icon: null }], vi.fn(), acted);
    expect(document.querySelector('.atlas-update-notice__title')).toBeNull();
    expect(document.querySelector('.atlas-update-notice__text')!.textContent).toBe('Atlas VTT 0.25.1 is installed.');
    button('Close').click();
    expect(acted).toHaveBeenCalledOnce();
    announcePatch([{ name: 'Atlas VTT', version: '0.25.1', icon: null }, { name: 'Books', version: '0.1.5', icon: null }], vi.fn(), vi.fn());
    expect([...document.querySelectorAll('.atlas-update-notice__text')].at(-1)!.textContent).toBe('Atlas VTT 0.25.1 and Books 0.1.5 are installed.');
  });
});
