import { describe, expect, it } from 'vitest';
import { declarations } from '../support/stylesheet';

const FLOATING_READ = '.asi-importer .asi-book-shell[data-panel=floating][data-reading]';
const IDLE = '.asi-importer[data-atlas-panel-idle] .asi-book-shell[data-panel=floating][data-reading]';

describe('a book read in a floating panel', () => {
  it('fits the pages and the side panel below the top row and the reader\'s bar, so no part of a page lies under a bar', () => {
    expect(declarations(`${FLOATING_READ} .asi-reader`)).toContain('display: contents');
    expect(declarations(`${FLOATING_READ} > .asi-scan__body`)).toContain('display: contents');
    expect(declarations(`${FLOATING_READ} .asi-reader-bar`)).toEqual(expect.arrayContaining(['grid-row: 2', 'background: var(--background-primary)']));
    expect(declarations(`${FLOATING_READ} .asi-reader__spread`)).toContain('grid-row: 3');
    expect(declarations(`${FLOATING_READ} .asi-reader-side`)).toContain('grid-row: 3');
  });

  it('fades the bars out while Atlas says the panel rests, and keeps the pages\' ground: only the pages are left in the frame', () => {
    for (const bar of ['> .asi-book-header', '.asi-reader-bar', '.asi-reader-side']) expect(declarations(`${IDLE} ${bar}`)).toEqual(expect.arrayContaining(['opacity: 0', 'pointer-events: none']));
    expect(declarations(`${IDLE} .asi-reader__spread`)).toEqual([]);
    expect(declarations(IDLE)).toEqual([]);
  });

  it('in book only gives the pages the whole panel with no ground of their own, cut with their corners, under the bars, the side panel as a sheet and a page\'s popover', () => {
    const bookOnly = `${FLOATING_READ}[data-book-only]`;
    expect(declarations(`${bookOnly} .asi-reader__spread`)).toEqual(expect.arrayContaining(['grid-column: 1/-1', 'grid-row: 1/-1', 'background: none']));
    expect(declarations(`${bookOnly} .asi-book-spread`)).toEqual(expect.arrayContaining(['inset: 0', 'border-radius: 15.5px']));
    expect(declarations(`${bookOnly} .asi-reader[data-side] .asi-reader-side`)).toEqual(expect.arrayContaining(['z-index: 7', 'border-radius: 10px', 'box-shadow: var(--shadow-l)']));
    expect(declarations(`${bookOnly} .asi-reader[data-side]:not([data-compact]) .asi-reader-side`)).toEqual(['margin: 8px']);
    // The scrim that closes a compact side panel lies under the bars (4), so a press on a bar reaches it.
    expect(declarations(`${bookOnly} .asi-reader__scrim`)).toEqual(['z-index: 3']);
    expect(declarations(`${bookOnly} .asi-reader-popover`)).toContain('z-index: 5');
  });

  it('gives a page the floating panel\'s corners, its bitmap included, in a floating panel and over the whole view alike', () => {
    for (const panel of ['floating', 'full']) {
      expect(declarations(`.asi-importer .asi-book-shell[data-panel=${panel}]`), panel).toContain('--asi-page-radius: 15.5px');
      for (const part of ['.asi-book-page', '.asi-book-page__canvas']) expect(declarations(`.asi-importer .asi-book-shell[data-panel=${panel}] ${part}`), panel).toContain('border-radius: var(--asi-page-radius)');
      // At the spine neither page has a corner of its own.
      expect(declarations(`.asi-importer .asi-book-shell[data-panel=${panel}] .asi-book-slot[data-side=left] .asi-book-page`), panel).toEqual(['border-top-right-radius: 0', 'border-bottom-right-radius: 0']);
    }
  });

  it('cuts a page zoomed past its view with rounded corners', () => {
    expect(declarations('.asi-importer .asi-book-shell[data-panel=floating] .asi-book-spread')).toContain('border-radius: calc(15.5px - 4px)');
  });

  it('leaves the pages almost the whole room in every tab', () => {
    expect(declarations('.asi-importer .asi-book-spread')).toContain('inset: 4px');
  });
  it('leaves two pages square where they meet at the spine, the leaf turning over them too', () => {
    const floating = '.asi-importer .asi-book-shell[data-panel=floating]';
    for (const part of ['.asi-book-page', '.asi-book-page__canvas', '.asi-book-page__placeholder']) {
      expect(declarations(`${floating} .asi-book-slot[data-side=left] ${part}`)).toEqual(['border-top-right-radius: 0', 'border-bottom-right-radius: 0']);
      expect(declarations(`${floating} .asi-book-slot[data-side=right] ${part}`)).toEqual(['border-top-left-radius: 0', 'border-bottom-left-radius: 0']);
      expect(declarations(`${floating} .asi-book-slot[data-side=single] ${part}`)).toEqual([]);
    }
    const turn = '.asi-importer .asi-book-spread__layer:has(> .asi-book-slot[data-side=right]) > .asi-page-turn';
    expect(declarations(`${turn} .asi-page-turn__face[data-hinge=left][data-round=left]`)).toEqual(['clip-path: none']);
    expect(declarations(`${turn}[data-hides=left] > .asi-page-turn__page`)).toEqual(['border-top-right-radius: 0', 'border-bottom-right-radius: 0']);
  });
  it('in book only shows the panel\'s ground where no page lies while the bars show, taking presses there, and none of it at rest', () => {
    const spread = '.asi-book-shell[data-panel=floating][data-reading][data-book-only] .asi-reader__spread';
    expect(declarations(`.asi-importer[data-atlas-panel]:not([data-atlas-panel-idle]) ${spread}`)).toEqual(['background-color: var(--background-secondary)', 'pointer-events: auto', 'transition-duration: 120ms']);
    // At rest the mode's own rule holds: no ground, and the shaped panel's frame lets a press through.
    expect(declarations(`${FLOATING_READ}[data-book-only] .asi-reader__spread`)).toContain('background: none');
    expect(declarations(`.asi-importer[data-atlas-panel-idle] ${spread}`)).toEqual([]);
    // The ground is rounded on all four corners, the side panel open or not: nothing of it shows past the rounded top row or side panel.
    const withSide = '.asi-importer .asi-book-shell[data-panel=floating][data-reading][data-book-only] .asi-reader[data-side]:not([data-compact]) .asi-reader__spread';
    for (const selector of [`.asi-importer ${spread}`, withSide]) expect(declarations(selector)).toContain('border-radius: var(--atlas-panel-inner-radius)');
  });
});
