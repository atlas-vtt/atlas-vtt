import React, { act } from 'react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cdp, page } from 'vitest/browser';
import '../../styles/importer.scss';
import '../../src/ui/common/primitives';
import type { TeachView } from '../../src/extract/extractionState';
import type { Rect } from '../../src/geometry/rect';
import { setLocale, TRANSLATIONS } from '../../src/i18n';
import type { BookDraft } from '../../src/scanJob/book/bookDraft';
import { partsOn } from '../../src/scanJob/book/statblockParts';
import type { ReadStatblock } from '../../src/scanJob/scanJobTypes';
import { BookBar } from '../../src/ui/scan/book/BookBar';
import { BookSaved } from '../../src/ui/scan/book/BookSaved';
import { useDraft } from '../../src/ui/scan/book/BookContext';
import { StatblockBox } from '../../src/ui/scan/book/StatblockBox';
import { Strip } from '../../src/ui/scan/book/Strip';
import { bookTemplate } from '../scanJob/bookSaveSupport';
import { bookPdf, fiveE, tickedDraftOf } from '../scanJob/scanFixtures';
import { OBSIDIAN } from '../support/kitStage';
import { renderInBook, type BookHarness } from './bookViewHarness';

/**
 * The statblock screen in every language, laid out by the importer's stylesheet in Chromium: what can be done with the
 * picked statblock is whole on a small window, nothing in the bar moves while the book is read again, and a note's link
 * on the saved screen draws no ring as the keyboard comes to it.
 */

/** What Obsidian's own stylesheet gives the screen: its sizes and colours, and its ring around a focused link. */
const STYLE = `
body { ${OBSIDIAN.dark} margin: 0; font: 13px sans-serif; }
a:focus-visible, button:focus-visible { box-shadow: 0 0 0 2px var(--background-modifier-border-focus); }
`;

const PAGE = { width: 600, height: 800 };
const LANGUAGES = Object.keys(TRANSLATIONS);

let harness: BookHarness | null = null;

beforeAll(async () => {
  await page.viewport(1500, 1000);
  document.head.append(Object.assign(document.createElement('style'), { textContent: STYLE }));
  document.body.className = 'theme-dark';
});

afterEach(() => {
  harness?.unmount();
  harness = null;
  setLocale('en');
});

const bookOf = (...found: ReadStatblock[]): BookDraft => tickedDraftOf(bookPdf('abc', 'Guide.pdf', 9), found, { templateId: 'builtin:5e-2024-monster', createMode: 'with', folder: 'B' });

/** Pages 1 and 2 of the book side by side in a window of `width`, under the bar and beside the strip. */
function mountSpread(draft: BookDraft, width: number): HTMLElement {
  const across = Math.floor((width - 400 - 8 - 12) / 2);
  const shown = { width: across, height: Math.round((across / PAGE.width) * PAGE.height) };
  const div = (className: string, children: React.ReactNode, style?: React.CSSProperties, key?: string): React.ReactElement => React.createElement('div', { className, style, ...(key ? { key } : {}) }, children);
  function Pages(): React.JSX.Element {
    const { statblocks } = useDraft();
    const sheet = (at: number): React.ReactElement => div('asi-book-slot', div('asi-book-page', partsOn(statblocks, at).map((part) => React.createElement(StatblockBox, { key: `${part.statblock.id}-${part.at}`, part, page: PAGE })), shown), shown, `${at}`);
    return div('asi-book-spread__layer', [sheet(1), sheet(2)], { gap: 12 });
  }
  const spread = div('asi-book__spread', div('asi-book-spread', div('asi-book-spread__pages', React.createElement(Pages))), undefined, 'spread');
  const main = div('asi-book__main', [spread, React.createElement(Strip, { key: 'strip', onUndo: () => undefined })], undefined, 'main');
  const bar = React.createElement(BookBar, { key: 'bar', onOptions: () => undefined, onSystem: () => undefined, onUndo: () => undefined });
  const shell = div('asi-importer asi-view', div('asi-scan asi-book-shell', div('asi-scan__body', div('asi-book', [bar, main]))), { position: 'fixed', left: 0, top: 0, width, height: 760, containerType: 'inline-size', containerName: 'asi-view' });
  harness = renderInBook(shell, draft, null, { template: bookTemplate(draft) }, 1, {}, { teacher: { frame: async () => undefined, unframe: async () => undefined, fix: async () => undefined, seen: () => undefined }, teaches: true });
  return harness.host;
}

const boxOf = (root: HTMLElement, selector: string): DOMRect => {
  const found = root.querySelector(selector);
  if (!found) throw new Error(`no ${selector}`);
  return found.getBoundingClientRect();
};

describe('what can be done with the picked statblock, on a window 1024 pixels wide', () => {
  const COLUMNS: readonly (readonly [string, number, Rect])[] = [['the left column of the left page', 1, [20, 120, 260, 480]], ['the right column of the right page', 2, [320, 120, 560, 480]], ['the whole width of a page', 2, [20, 120, 580, 480]]];
  for (const [where, at, rect] of COLUMNS) {
    it(`is whole on the pages under a statblock in ${where}, in every language`, () => {
      for (const language of LANGUAGES) {
        setLocale(language);
        const root = mountSpread(bookOf({ ...fiveE(at, 'Mire Dragon'), rect }), 1024);
        harness?.click(root.querySelector('.asi-book-box__pick'));
        const [spread, actions] = [boxOf(root, '.asi-book-spread'), boxOf(root, '.asi-book-box__actions')];
        expect([actions.left >= spread.left, actions.right <= spread.right], `${language}: ${actions.left} to ${actions.right} in ${spread.left} to ${spread.right}`).toEqual([true, true]);
        harness?.unmount();
        harness = null;
      }
    });
  }
});

describe('the bar while a book is taught', () => {
  it('keeps every control where it is as the book is read again, as values are left to check and as all are checked, in every language', () => {
    const teach = (kind: 'reading' | 'settled', found: number | null): { readonly teach: TeachView } => ({ teach: { state: { phase: { kind }, step: 1, found, toCheck: 0, unsure: [], fixes: [] }, fixes: [], corrections: [], result: null } });
    for (const language of LANGUAGES) {
      setLocale(language);
      const root = mountSpread(bookOf(fiveE(1, 'Aboleth', {}, ['hp-unchecked'])), 1480);
      const seen = (): readonly [string, number] => [root.querySelector('.asi-book-bar__teach')?.textContent ?? '', boxOf(root, '.asi-book-bar__add').left];
      harness?.set(teach('reading', null));
      const reading = seen();
      harness?.set(teach('settled', 2));
      const left = seen();
      act(() => { harness?.click([...root.querySelectorAll('button')].find((each) => each.className.includes('asi-book-box__tick'))); });
      const none = seen();
      expect(new Set([reading[0], left[0], none[0]]).size, language).toBe(3);
      expect([left[1] - reading[1], none[1] - reading[1]], language).toEqual([0, 0]);
      harness?.unmount();
      harness = null;
    }
  });
});

describe('a note\'s link on the saved screen', () => {
  it('draws no ring as the keyboard comes to it', async () => {
    const summary = { statblocks: 1, notes: [{ name: 'Owlbear', path: 'B/Owlbear.md', token: true, how: 'merged' as const }], pictures: 0, tokens: 0, folder: 'B', library: null, leftOut: [], patched: 0, conflicts: 0, keptPictures: 0 };
    const shell = React.createElement('div', { className: 'asi-importer asi-view' }, React.createElement('button', { type: 'button', id: 'before' }), React.createElement(BookSaved, { onUndo: () => undefined }));
    harness = renderInBook(shell, bookOf(fiveE(1, 'Owlbear')), null, { summary });
    harness.host.querySelector<HTMLElement>('#before')?.focus();
    const browser = cdp() as unknown as { send(method: string, params: Record<string, unknown>): Promise<unknown> };
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', false);
    for (const type of ['keyDown', 'keyUp']) await browser.send('Input.dispatchKeyEvent', { type, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await new Promise((done) => requestAnimationFrame(done));
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
    const link = harness.host.querySelector('.asi-saved-notes__link');
    if (!link) throw new Error('no link');
    expect([document.activeElement, link.matches(':focus-visible')]).toEqual([link, true]);
    const { outlineStyle, boxShadow } = getComputedStyle(link);
    expect([outlineStyle, boxShadow]).toEqual(['none', 'none']);
  });
});
