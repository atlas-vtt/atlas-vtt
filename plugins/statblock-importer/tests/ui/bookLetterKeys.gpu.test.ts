import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { act } from 'react';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { openOverlayBook, type OverlayBook } from '../support/overlayBook';

/**
 * The book's letters with real keys, in the real overlay and panel layer, as Obsidian's keymap hands them to the view
 * that has the focus: D opens the page in view in another view, up to the views a book may have; W closes the view it
 * was pressed in with its close motion while the others stay; M stashes it with its stash motion, in Zen mode too; B marks the page in Zen mode with its bars hidden, the
 * ribbon on the page; L puts the page's link on the clipboard. No key the book used reaches the window unprevented,
 * where Atlas's map would take it.
 */

let rig: OverlayBook | null = null;

beforeAll(async () => {
  await page.viewport(1920, 960);
});

afterEach(async () => {
  await rig?.dispose();
  rig = null;
});

const wait = (ms: number): Promise<void> => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));
const frames = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.asi-panel')];
const open = (): HTMLElement[] => frames().filter((frame) => frame.dataset.place !== 'closing');
const pageOf = (frame: HTMLElement): string | null => frame.querySelector('.asi-reader-page')?.getAttribute('data-reader-page') ?? null;
const titleOf = (frame: HTMLElement): string => frame.querySelector('.asi-scan__file')?.textContent ?? '';

/** Gives `frame` the focus, as a press on its pages does, then presses `key`. */
async function pressIn(frame: HTMLElement, key: string): Promise<void> {
  const host = frame.querySelector<HTMLElement>('.asi-panel__host');
  act(() => host?.focus({ preventScroll: true }));
  await userEvent.keyboard(key);
  await wait(900);
}

describe('W and D: the view\'s letters with real keys', () => {
  it('D opens the page in view in another view up to three, and W closes only the view it was pressed in, with its motion', async () => {
    rig = await openOverlayBook({ page: 3 });
    const [first] = frames();
    if (!first) throw new Error('The book did not open.');
    await pressIn(first, 'd');
    const two = open();
    two.forEach((frame, at) => {
      frame.style.left = `${20 + at * 640}px`;
      frame.style.width = '620px';
    });
    expect([two.length, two.map(pageOf), titleOf(two[1]!)]).toEqual([2, ['3', '3'], t('panel.viewName', { name: 'Field Guide', number: 2 })]);
    await pressIn(first, 'd');
    await pressIn(first, 'd');
    expect(open().length).toBe(3);
    await page.screenshot({ path: '__screenshots__/letter-keys-three-views.png' });

    const second = open()[1]!;
    const host = second.querySelector<HTMLElement>('.asi-panel__host');
    act(() => host?.focus({ preventScroll: true }));
    await userEvent.keyboard('w');
    await wait(60);
    // Closing as its close button closes it: it leaves by the layer's exit, the other views standing.
    expect([second.dataset.place, open().length]).toEqual(['closing', 2]);
    for (let tries = 0; tries < 60 && frames().length > 2; tries++) await wait(50);
    expect([frames().length, second.isConnected, frames().includes(first)]).toEqual([2, false, true]);
    expect(rig.heard).toEqual([]);
  });
});

describe('M: the view\'s stash letter with real keys', () => {
  it('M stashes only the view it was pressed in, as its stash button does, in Zen mode with the bars hidden', async () => {
    rig = await openOverlayBook({ page: 4, zen: true });
    const [first] = frames();
    if (!first) throw new Error('The book did not open.');
    await pressIn(first, 'd');
    const [, second] = open();
    if (!second) throw new Error('D opened no other view.');
    second.style.left = '700px';
    await pressIn(second, 'm');
    for (let tries = 0; tries < 40 && !document.querySelector('.asi-stash__heap'); tries++) await wait(50);
    await page.screenshot({ path: '__screenshots__/letter-keys-stash-zen.png' });
    expect({
      places: [first.dataset.place, second.dataset.place],
      kept: [frames().length, second.isConnected],
      heap: document.querySelector('.asi-stash__heap') !== null,
      heard: rig.heard,
    }).toEqual({ places: ['floating', 'stashed'], kept: [2, true], heap: true, heard: [] });
  });
});

describe('B and L: the page\'s letters with real keys', () => {
  it('B marks the page in view in Zen mode, the bars hidden, and its ribbon shows; B again takes it off', async () => {
    rig = await openOverlayBook({ page: 5, zen: true });
    const [frame] = frames();
    if (!frame) throw new Error('The book did not open.');
    await pressIn(frame, 'b');
    // A page newly marked opens its name to be typed, as the button does; Escape lets it be.
    await userEvent.keyboard('{Escape}');
    await wait(300);
    const marked = [rig.job.reader.store.getState().bookmarks, frame.querySelector('.asi-reader-page[data-reader-page="5"] .asi-bookmark-ribbon__mark') !== null];
    await page.screenshot({ path: '__screenshots__/letter-keys-bookmark-zen.png' });
    await pressIn(frame, 'b');
    expect({ marked, after: rig.job.reader.store.getState().bookmarks, heard: rig.heard }).toEqual({ marked: [[5], true], after: [], heard: [] });
  });

  it('L puts the link to the page in view on the clipboard and says so', async () => {
    const copied: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (text: string) => { copied.push(text); return Promise.resolve(); } } });
    rig = await openOverlayBook({ page: 6 });
    const [frame] = frames();
    if (!frame) throw new Error('The book did not open.');
    await pressIn(frame, 'l');
    const notices = [...document.querySelectorAll('.notice')].map((notice) => notice.textContent);
    expect({ copied, notices, heard: rig.heard }).toEqual({
      copied: [`[[Books/Field Guide.pdf#page=7|${t('reader.link.alias', { book: 'Field Guide', page: 7 })}]]`],
      notices: [t('reader.link.copied')],
      heard: [],
    });
  });
});
