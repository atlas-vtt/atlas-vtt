import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import '../../styles/importer.scss';
import { PlaceInbox } from '../../src/read/placeInbox';
import { BookShell } from '../../src/ui/panel/BookShell';
import { freshView, type KeptView } from '../../src/ui/panel/keptView';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { panelOf } from '../support/panelStandIn';
import { openToolBook, THEMES, type ToolBook } from '../support/toolBook';

/**
 * A book at the size that fits in its panel is at the size that fits in its own window, which is another document (a
 * frame here, as Obsidian's pop-out is another window), from the window's first frame, at each of two window sizes and
 * after the window is resized;
 * and again at the size that fits in its panel once it is back. The room the spread last had is remembered per window.
 */

let book: ToolBook | null = null;
const roots: Root[] = [];

beforeAll(async () => {
  await page.viewport(1600, 1000);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
});

afterEach(async () => {
  act(() => roots.splice(0).forEach((root) => root.unmount()));
  document.querySelectorAll('iframe').forEach((frame) => frame.remove());
  await book?.unmount();
  book = null;
});

const settle = (ms = 500): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));

/** Whether the pages in `host` fill their view in one direction and stay inside it in the other: the size that fits. */
function atFit(host: HTMLElement): { readonly fits: boolean; readonly said: string } {
  const view = host.querySelector('.asi-book-spread')!.getBoundingClientRect();
  const pages = [...host.querySelectorAll('.asi-book-slot')].map((slot) => slot.getBoundingClientRect());
  const width = Math.max(...pages.map((each) => each.right)) - Math.min(...pages.map((each) => each.left));
  const height = Math.max(...pages.map((each) => each.bottom)) - Math.min(...pages.map((each) => each.top));
  const fills = Math.abs(width - view.width) <= 2 || Math.abs(height - view.height) <= 2;
  return { fits: fills && width <= view.width + 2 && height <= view.height + 2, said: JSON.stringify({ view: [view.width, view.height], pages: [width, height] }) };
}

/** A window of the book's own, `width` by `height`: another document, with Obsidian's helpers and the importer's styles. */
function windowFor(opened: ToolBook, kept: KeptView, width: number, height: number): { readonly frame: HTMLIFrameElement; readonly host: HTMLElement } {
  const frame = document.body.appendChild(document.createElement('iframe'));
  frame.style.cssText = `position: fixed; left: 0; top: 0; width: ${width}px; height: ${height}px; border: 0`;
  const win = frame.contentWindow as Window & typeof globalThis;
  const doc = frame.contentDocument!;
  // Obsidian gives a pop-out's elements the helpers it gives the main window's, each with its own window.
  for (const [own, main] of [[win.HTMLElement.prototype, HTMLElement.prototype], [win.Node.prototype, Node.prototype]] as const) {
    for (const name of ['createDiv', 'createEl', 'addClass', 'setCssProps', 'empty']) {
      const descriptor = Object.getOwnPropertyDescriptor(main, name);
      if (descriptor && !(name in own)) Object.defineProperty(own, name, descriptor);
    }
  }
  Object.defineProperty(win.HTMLElement.prototype, 'win', { configurable: true, get(this: HTMLElement) { return this.ownerDocument.defaultView; } });
  Object.defineProperty(win.Node.prototype, 'doc', { configurable: true, get(this: Node) { return this.ownerDocument; } });
  for (const style of document.head.querySelectorAll('style')) doc.head.append(style.cloneNode(true));
  doc.body.style.cssText = `${THEMES.dark} margin: 0; height: ${height}px; font-family: sans-serif; font-size: 13px; --input-height: 30px;`;
  const host = doc.body.appendChild(doc.createElement('div'));
  host.className = 'asi-panel__host asi-importer asi-view';
  host.dataset.atlasPanel = 'full';
  host.style.cssText = 'position: absolute; inset: 0;';
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(React.createElement(PanelProvider, { value: panelOf(opened.job, { settings: opened.settings, keys: opened.keys, kept }), children: React.createElement(BookShell, { inbox: new PlaceInbox() }) })));
  return { frame, host };
}

describe('a book moved into a window of its own', () => {
  for (const [width, height] of [[1280, 860], [900, 760]] as const) {
    it(`is at the size that fits there as it was in its panel, in a window ${width} by ${height}, and after the window is resized`, async () => {
      const kept = freshView();
      const opened = await openToolBook({ mode: 'floating', width: 1100, height: 700, page: 1, layout: 'spread', kept });
      book = opened;
      await settle();
      const panel = atFit(opened.host);
      const { frame, host } = windowFor(opened, kept, width, height);
      // From its first frame: not at the size its panel had.
      const first = atFit(host);
      await settle(800);
      const moved = atFit(host);
      frame.style.width = `${width - 200}px`;
      frame.style.height = `${height - 120}px`;
      frame.contentDocument!.body.style.height = `${height - 120}px`;
      await settle(800);
      const resized = atFit(host);
      expect([panel.fits, first.fits, moved.fits, resized.fits], JSON.stringify({ panel: panel.said, first: first.said, moved: moved.said, resized: resized.said })).toEqual([true, true, true, true]);
    });
  }

  it('is at the size that fits in its panel again once it is back', async () => {
    const kept = freshView();
    const opened = await openToolBook({ mode: 'floating', width: 1100, height: 700, page: 1, layout: 'spread', kept });
    book = opened;
    await settle();
    windowFor(opened, kept, 1280, 860);
    await settle(800);
    // Back in the main window: a new page of the book, in a panel of the size the first had.
    const back = document.body.appendChild(document.createElement('div'));
    back.className = 'asi-panel__host asi-importer asi-view';
    back.dataset.atlasPanel = 'floating';
    back.style.cssText = `${THEMES.dark} position: fixed; left: 20px; top: 20px; width: 1100px; height: 700px; font-family: sans-serif; font-size: 13px; --input-height: 30px;`;
    const root = createRoot(back);
    roots.push(root);
    act(() => root.render(React.createElement(PanelProvider, { value: panelOf(opened.job, { settings: opened.settings, keys: opened.keys, kept }), children: React.createElement(BookShell, { inbox: new PlaceInbox() }) })));
    await settle(800);
    const fit = atFit(back);
    expect(fit.fits, fit.said).toBe(true);
    back.remove();
  });
});
