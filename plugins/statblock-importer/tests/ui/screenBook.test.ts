// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App as ObsidianApp, type Scope } from '../mocks/obsidian';
import { t } from '../../src/i18n';
import { press, screen, settle, type Screen } from '../support/screenBoxBook';
import { mountPanel } from '../tokens/tokensPanel';

/**
 * A book read in a box of Atlas's DM screen, as `BookProvider.show` puts it there: the reader alone, its keys heard in
 * the box under a pane that stops every key as Atlas's does, its record the one the book's panel shows, and nothing left
 * once taken away. jsdom lays nothing out: the box is 1,600 pixels wide, a page 300 by 400.
 */

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

/**
 * Ctrl+F as Obsidian's keymap hands it on, before any listener of the page: to the scope pushed last, then to its
 * parents, down to the app's, where Obsidian's own search takes the chord. Only a chord no scope stopped reaches the page.
 */
function chord(app: ObsidianApp): void {
  const event = new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true });
  for (let scope: Scope | undefined = app.keymap.scopes.at(-1) ?? app.scope; scope; scope = scope.parent) {
    const binding = scope.keys.find((each) => each.key === 'f' && each.modifiers.join() === 'Mod');
    if (binding?.func(event) === false) return;
  }
  act(() => void (document.activeElement ?? document.body).dispatchEvent(event));
}

/** The first page a view shows. */
const shownPage = (root: ParentNode): number => Number(root.querySelector('[data-reader-page]')?.getAttribute('data-reader-page'));

const unopened = (book: Screen): boolean | undefined => book.library.getSnapshot().books.find((each) => each.sha256 === book.rig.job.sha256)?.unopened;

describe('a book in a box of Atlas\'s DM screen', () => {
  it('is the reader alone, filling the box, and the box is empty and plain again once it is taken away', async () => {
    const book = await screen();
    let remove: () => void = () => undefined;
    act(() => {
      remove = book.screens.show(book.rig.job.sha256, book.host);
    });
    await settle();
    expect([book.host.querySelector('.asi-screen-book .asi-reader-bar') !== null, book.host.querySelector('.asi-reader-page') !== null]).toEqual([true, true]);
    const absent = ['.asi-reader-tools', '.asi-panel__buttons', '.asi-book-header', `[aria-label="${t('reader.bookOnly.on')}"]`];
    expect(absent.filter((selector) => book.host.querySelector(selector) !== null)).toEqual([]);
    act(() => remove());
    expect([book.host.childNodes.length, book.host.className, document.body.querySelectorAll('.asi-portal').length]).toEqual([0, '', 0]);
  });

  it('goes with the importer, which takes every book it shows in Atlas\'s boxes away', async () => {
    const book = await screen();
    const other = book.pane.appendChild(document.createElement('div'));
    act(() => {
      book.screens.show(book.rig.job.sha256, book.host);
      book.screens.show(book.rig.job.sha256, other);
    });
    await settle();
    act(() => book.screens.closeAll());
    expect([book.host.childNodes.length, other.childNodes.length]).toEqual([0, 0]);
  });

  it('counts as opened, as from its card', async () => {
    const book = await screen('c1');
    expect(unopened(book)).toBe(true);
    act(() => void book.screens.show(book.rig.job.sha256, book.host));
    await vi.waitFor(() => expect(unopened(book)).toBe(false));
  });

  it('says in one line that a book the library does not hold is not there', async () => {
    const book = await screen();
    act(() => void book.screens.show('f'.repeat(64), book.host));
    await settle();
    expect([book.host.textContent, book.host.querySelector('.asi-reader')]).toEqual([t('reader.screen.missing'), null]);
  });

  it('shown twice in one box is there once, and the first showing taken away leaves the second', async () => {
    const book = await screen();
    let first: () => void = () => undefined;
    act(() => {
      first = book.screens.show(book.rig.job.sha256, book.host);
    });
    act(() => void book.screens.show(book.rig.job.sha256, book.host));
    await settle();
    act(() => first());
    expect(book.host.querySelectorAll('.asi-screen-book').length).toBe(1);
  });

  it('keeps the book\'s marks with its panel: a bookmark made in either shows in the other\'s list', async () => {
    const book = await screen();
    const panel = mountPanel({ job: book.rig.job, vault: book.vault });
    act(() => void book.screens.show(book.rig.job.sha256, book.host));
    await settle();
    const marked = (root: ParentNode): number => root.querySelectorAll('.asi-book-marks__rows li').length;
    // A book without an outline opens its side panel on its pages.
    panel.click([...panel.host.querySelectorAll('.asi-reader-side__tabs button')].find((button) => button.textContent === t('reader.side.bookmarks')));
    act(() => book.host.querySelector<HTMLButtonElement>(`[aria-label="${t('book.bookmarks.markKey', { key: 'B' })}"]`)?.click());
    await settle();
    expect([marked(book.host), marked(panel.host)]).toEqual([1, 1]);
    panel.click(named(panel.host, t('book.next')));
    panel.click(named(panel.host, t('book.bookmarks.markKey', { key: 'B' })));
    await settle();
    expect([marked(book.host), marked(panel.host)]).toEqual([2, 2]);
    panel.unmount();
  });

  it('hears its keys inside the box, under a pane that lets none go further', async () => {
    const book = await screen();
    act(() => void book.screens.show(book.rig.job.sha256, book.host));
    await settle();
    const before = book.rig.job.reader.store.getState().page;
    press(book.host.querySelector('.asi-book-spread'), 'ArrowRight');
    await settle();
    expect([book.rig.job.reader.store.getState().page > before, book.reached]).toEqual([true, ['ArrowRight']]);
  });

  it('lets Escape close what is open in the book first, and gives it to Atlas only once nothing is', async () => {
    const book = await screen();
    act(() => void book.screens.show(book.rig.job.sha256, book.host));
    await settle();
    const page = book.rig.job.reader.store.getState().page;
    act(() => book.rig.job.reader.edit({ type: 'highlight', highlight: { id: 'h1', page, rects: [[0, 0, 600, 800]], text: 'gate', color: 'yellow', createdAt: 1 } }));
    const sheet = book.host.querySelector(`[data-reader-page="${page}"]`);
    act(() => {
      sheet?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 150, clientY: 200 }));
      sheet?.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 150, clientY: 200 }));
    });
    await settle();
    expect(book.host.querySelector('.asi-reader-popover')).not.toBeNull();
    press(sheet, 'Escape');
    expect([book.host.querySelector('.asi-reader-popover'), book.reached]).toEqual([null, []]);
    press(sheet, 'Escape');
    expect(book.reached).toEqual(['Escape']);
  });

  it('opens its search on Ctrl+F from inside the box, though Obsidian takes the chord before the page hears it', async () => {
    const book = await screen();
    const app = book.vault.app as unknown as ObsidianApp;
    app.scope.register(['Mod'], 'f', () => false);
    act(() => void book.screens.show(book.rig.job.sha256, book.host));
    await settle();
    chord(app);
    expect(book.host.querySelector('.asi-book-find[data-open]')).toBeNull();
    act(() => book.host.querySelector<HTMLElement>('.asi-book-spread')?.focus());
    chord(app);
    await settle();
    expect([book.host.querySelector('.asi-book-find[data-open]') !== null, document.activeElement?.getAttribute('role')]).toEqual([true, 'combobox']);
    act(() => document.body.appendChild(document.createElement('button')).focus());
    expect(app.keymap.scopes).toEqual([]);
  });

  it('closes an open search on Escape wherever the focus went in the book, and keeps the keys', async () => {
    const book = await screen();
    act(() => void book.screens.show(book.rig.job.sha256, book.host));
    await settle();
    act(() => named(book.host, t('book.find.label', { key: 'Ctrl+F' }))?.click());
    await settle();
    const control = book.host.querySelector<HTMLButtonElement>(`[aria-label="${t('book.next')}"]`);
    act(() => control?.focus());
    press(control, 'Escape');
    expect([book.host.querySelector('.asi-book-find[data-open]'), book.reached]).toEqual([null, []]);
    press(control, 'Escape');
    expect(book.reached).toEqual(['Escape']);
  });

  it('keeps each view on its own page while both are shown, and opens one again on the page the book was left on', async () => {
    const book = await screen();
    let panel = mountPanel({ job: book.rig.job, vault: book.vault });
    let remove: () => void = () => undefined;
    act(() => {
      remove = book.screens.show(book.rig.job.sha256, book.host);
    });
    await settle();
    const start = shownPage(book.host);
    panel.click(named(panel.host, t('book.next')));
    await settle();
    const turnedInPanel = shownPage(panel.host);
    act(() => named(book.host, t('book.next'))?.click());
    act(() => named(book.host, t('book.next'))?.click());
    await settle();
    const turnedOnScreen = shownPage(book.host);
    expect([turnedInPanel > start, turnedOnScreen > turnedInPanel, shownPage(panel.host)]).toEqual([true, true, turnedInPanel]);
    act(() => remove());
    act(() => void book.screens.show(book.rig.job.sha256, book.host));
    await settle();
    panel.unmount();
    panel = mountPanel({ job: book.rig.job, vault: book.vault });
    await settle();
    expect([shownPage(book.host), shownPage(panel.host)]).toEqual([turnedOnScreen, turnedOnScreen]);
    panel.click(named(panel.host, t('book.previous')));
    await settle();
    expect(shownPage(book.host)).toBe(turnedOnScreen);
    panel.unmount();
  });
});

function named(root: ParentNode, label: string): HTMLButtonElement | null {
  return root.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`);
}
