// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { press, screen, settle } from '../support/screenBoxBook';
import { mountPanel } from '../tokens/tokensPanel';

/**
 * Every way the reader lets go of the focus a control of it had, walked in a box of Atlas's DM screen and in the book's
 * panel: the search closed by Escape, a highlight's popover closed by Escape, a bookmark's name typed, the side panel
 * closed while the focus was in it, a button disabled under the focus. The focus stays in the book each time, never on
 * the document's body, where the box's keys reach no book.
 */

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

const named = (root: ParentNode, label: string): HTMLButtonElement | null => root.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`);

/** Where the focus is after a step: in the book's pages, elsewhere in the book, or out of it. */
function focusIn(root: Element): string {
  const active = document.activeElement;
  if (!active || active === document.body) return 'body';
  if (active.matches('.asi-book-spread')) return 'pages';
  return root.contains(active) ? 'book' : 'outside';
}

/** A key pressed on a control, as the view hears it. */
type Press = (target: Element | null, key: string) => void;

/** Walks every way out in the book under `root`, each from a control that had the focus; where the focus went after each. */
async function walk(root: HTMLElement, edit: () => void, press: Press): Promise<Record<string, string>> {
  const landed: Record<string, string> = {};
  const focus = (element: HTMLElement | null | undefined): void => act(() => element?.focus());

  act(() => named(root, t('book.find.label', { key: 'Ctrl+F' }))?.click());
  await settle();
  const field = root.querySelector<HTMLInputElement>('.asi-book-find input');
  focus(field);
  press(field, 'Escape');
  await settle();
  landed.search = focusIn(root);

  edit();
  const sheet = root.querySelector('[data-reader-page]');
  act(() => {
    sheet?.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 150, clientY: 200 }));
    sheet?.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, button: 0, clientX: 150, clientY: 200 }));
  });
  await settle();
  const color = root.querySelector<HTMLElement>('.asi-reader-popover button');
  focus(color);
  press(color, 'Escape');
  await settle();
  landed.popover = color ? focusIn(root) : 'no popover';

  act(() => named(root, t('book.bookmarks.markKey', { key: 'B' }))?.click());
  await settle();
  const name = root.querySelector<HTMLInputElement>('.asi-book-marks__input');
  focus(name);
  press(name, 'Enter');
  await settle();
  landed.name = name ? focusIn(root) : 'no name field';

  focus(root.querySelector<HTMLElement>('.asi-reader-side button'));
  act(() => named(root, t('reader.side.hide'))?.click());
  await settle();
  landed.side = focusIn(root);

  const zoomIn = named(root, t('book.zoomIn'));
  focus(zoomIn);
  // Chromium lets go of the focus of a button disabled under it; jsdom keeps it, and blurs no disabled button.
  act(() => {
    zoomIn?.blur();
    zoomIn?.setAttribute('disabled', '');
  });
  await settle();
  landed.disabled = focusIn(root);
  return landed;
}

const KEPT = { search: 'pages', popover: 'pages', name: 'book', side: 'pages', disabled: 'pages' };

describe('the focus a control of the reader lets go of', () => {
  it('stays in the book in a box of Atlas\'s DM screen, whose keys still turn its pages', async () => {
    const book = await screen();
    act(() => void book.screens.show(book.rig.job.sha256, book.host));
    await settle();
    const page = book.rig.job.reader.store.getState().page;
    const highlight = (): void => act(() => book.rig.job.reader.edit({ type: 'highlight', highlight: { id: 'h1', page, rects: [[0, 0, 600, 800]], text: 'gate', color: 'yellow', createdAt: 1 } }));
    expect(await walk(book.host, highlight, press)).toEqual(KEPT);
    const before = book.rig.job.reader.store.getState().page;
    press(document.activeElement, 'ArrowRight');
    await settle();
    expect(book.rig.job.reader.store.getState().page).toBeGreaterThan(before);
  });

  it('stays in the book in its panel', async () => {
    const book = await screen();
    const panel = mountPanel({ job: book.rig.job, vault: book.vault });
    await settle();
    const page = book.rig.job.reader.store.getState().page;
    const highlight = (): void => act(() => book.rig.job.reader.edit({ type: 'highlight', highlight: { id: 'h2', page, rects: [[0, 0, 600, 800]], text: 'gate', color: 'yellow', createdAt: 1 } }));
    expect(await walk(panel.host, highlight, (target, key) => void panel.key(target, key))).toEqual(KEPT);
    panel.unmount();
  });
});

describe('the side panel and the keys in Atlas\'s DM screen', () => {
  it('closes on Escape where it lies over the pages in a narrow box, and the book keeps the keys', async () => {
    const book = await screen();
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(600);
    act(() => void book.screens.show(book.rig.job.sha256, book.host));
    await settle();
    act(() => named(book.host, t('reader.side.show'))?.click());
    await settle();
    const opened = book.host.querySelector('.asi-reader-side') !== null;
    press(book.host.querySelector('.asi-book-spread'), 'Escape');
    await settle();
    expect([opened, book.host.querySelector('.asi-reader-side'), book.reached]).toEqual([true, null, []]);
  });

  it('lets Escape go on to Atlas where it stands beside the pages in a wide box', async () => {
    const book = await screen();
    act(() => void book.screens.show(book.rig.job.sha256, book.host));
    await settle();
    press(book.host.querySelector('.asi-book-spread'), 'Escape');
    expect([book.host.querySelector('.asi-reader-side') !== null, book.reached]).toEqual([true, ['Escape']]);
  });

  it('hands the focus back to the pages after a press of the pointer on a bar button, and leaves it on one a key pressed', async () => {
    const book = await screen();
    act(() => void book.screens.show(book.rig.job.sha256, book.host));
    await settle();
    const click = (button: HTMLElement | null, detail: number): void => act(() => {
      button?.focus();
      button?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail }));
    });
    click(named(book.host, t('reader.side.hide')), 1);
    await settle();
    const afterPointer = focusIn(book.host);
    click(named(book.host, t('reader.side.show')), 0);
    await settle();
    expect([afterPointer, document.activeElement?.getAttribute('aria-label')]).toEqual(['pages', t('reader.side.hide')]);
  });
});
