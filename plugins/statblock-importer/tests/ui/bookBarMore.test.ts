// @vitest-environment jsdom
import React, { act } from 'react';
import { Menu } from 'obsidian';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import type { ImporterSettings } from '../../src/plugin/importerSettings';
import { BookBar } from '../../src/ui/scan/book/BookBar';
import { MIN_ZOOM, ZOOM_STEP } from '../../src/ui/read/spreadZoom';
import { bookPdf, fiveE } from '../scanJob/scanFixtures';
import { renderInBook, type BookHarness } from './bookViewHarness';

const CHOICE = { templateId: 'builtin:5e-2024-monster', createMode: 'with', folder: 'Deep Dwellers' } as const;

interface ShownItem {
  readonly title: string;
  readonly disabled: boolean;
  readonly handler: ((event: MouseEvent) => unknown) | null;
}

let harness: BookHarness | null = null;
afterEach(() => {
  harness?.unmount();
  Reflect.set(Menu, 'shown', null);
});

/** The bar as a narrow panel shows it, its zoom group taken out of its row, unless `wide`. */
function mounted(setPageLayout: (layout: string) => void = () => undefined, onSystem: () => void = () => undefined, wide = false): BookHarness {
  const draft = draftOf(bookPdf('abc', 'Deep Dwellers.pdf', 9), [fiveE(1, 'Aboleth'), fiveE(4, 'Ogre')], CHOICE);
  const view = renderInBook(React.createElement(BookBar, { onOptions: () => undefined, onSystem, onUndo: () => undefined }), draft, null, {}, 4, { settings: { setPageLayout } as unknown as ImporterSettings });
  const zoom = view.host.querySelector<HTMLElement>('.asi-book-bar__zoom');
  if (zoom && !wide) zoom.style.display = 'none';
  return view;
}

/** Opens the bar's menu and gives its items as the shared stand-in for `obsidian` recorded them. */
function openMenu(view: BookHarness): ShownItem[] {
  view.click(view.host.querySelector('[aria-label="More"]'));
  return (Reflect.get(Menu, 'shown') as { items: ShownItem[] } | null)?.items ?? [];
}

function choose(view: BookHarness, title: string): void {
  const item = openMenu(view).find((each) => each.title === title);
  if (!item?.handler) throw new Error(`no item "${title}"`);
  const handler = item.handler;
  act(() => {
    handler(new MouseEvent('click'));
  });
}

describe('the menu of the book bar', () => {
  it('changes the game system the book is read for, and holds nothing more while the bar is wide', () => {
    const onSystem = vi.fn();
    harness = mounted(undefined, onSystem, true);
    expect(openMenu(harness).map((item) => item.title)).toEqual(['Game system']);
    choose(harness, 'Game system');
    expect(onSystem).toHaveBeenCalledOnce();
  });
});

describe('the menu of a narrow book bar', () => {
  it('holds what the narrow bar takes out of its row: the bookmark, one page or two, the zoom and the ticking', () => {
    harness = mounted();
    expect(openMenu(harness).map((item) => [item.title, item.disabled])).toEqual([
      ['Game system', false],
      ['Bookmark current page', false],
      ['One-page layout', false],
      ['Zoom out', true],
      ['Zoom in', false],
      ['Fit the pages', true],
      ['Select all', false],
      ['Deselect all', true],
    ]);
  });

  it('bookmarks the spread in view on its first page and turns to a bookmark, zooms, switches the layout, and ticks and unticks every statblock', () => {
    harness = mounted();
    choose(harness, 'Bookmark current page');
    expect(openMenu(harness).slice(1, 3).map((item) => item.title)).toEqual(['Remove bookmark', 'p. 4']);
    harness.click(harness.host.querySelector('[aria-label="Next pages"]'));
    expect(harness.viewer().page).not.toBe(3);
    choose(harness, 'p. 4');
    expect(harness.viewer().page).toBe(3);
    choose(harness, 'Zoom in');
    expect(harness.viewer().zoom).toBeCloseTo(MIN_ZOOM * ZOOM_STEP);
    choose(harness, 'One-page layout');
    expect(harness.record().layout).toBe('single');
    const ticking = (): [string, boolean][] | undefined => harness ? openMenu(harness).slice(-2).map((item) => [item.title, item.disabled]) : undefined;
    choose(harness, 'Select all');
    expect([harness.edits.at(-1), ticking()]).toEqual([{ type: 'tickAll', included: true }, [['Select all', true], ['Deselect all', false]]]);
    choose(harness, 'Deselect all');
    expect([harness.edits.at(-1), ticking()]).toEqual([{ type: 'tickAll', included: false }, [['Select all', false], ['Deselect all', true]]]);
  });
});
