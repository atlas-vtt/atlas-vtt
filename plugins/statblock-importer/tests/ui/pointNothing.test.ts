// @vitest-environment jsdom
import React, { act, useMemo, useReducer } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import type { ImporterSettings } from '../../src/plugin/importerSettings';
import type { LayerLine } from '../../src/scan/scanTypes';
import { draftOf } from '../../src/scanJob/book/bookDraft';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { PagesProvider } from '../../src/ui/read/PagesContext';
import { ScanKeys } from '../../src/ui/read/scanKeys';
import { ArtSources } from '../../src/ui/scan/book/artSources';
import { BookViewProvider } from '../../src/ui/scan/book/BookContext';
import { PageView } from '../../src/ui/scan/book/PageView';
import { initialViewer, viewerReducer, type ViewerAction } from '../../src/ui/scan/book/viewerState';
import { WordCache } from '../../src/ui/scan/book/wordCache';
import { bookTemplate } from '../scanJob/bookSaveSupport';
import { bookPdf, fiveE } from '../scanJob/scanFixtures';
import { memoryReader } from '../read/readerFixtures';
import { panelOf } from '../support/panelStandIn';
import { sessionStandIn } from '../support/sessionStandIn';
import { unloadAfterTest } from '../support/unloadAfterTest';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

/** A page the size it is drawn at, so a pointer's place on screen is its place on the page. */
const PAGE = { width: 300, height: 400 };
const art = new ArtSources({ vaultSrc: () => null, cropPicture: () => new Promise(() => undefined) });

const line = (y: number, words: readonly (readonly [string, number, number])[]): LayerLine => ({ x0: words[0]?.[1] ?? 0, y0: y, x1: words.at(-1)?.[2] ?? 0, y1: y + 10, text: words.map(([text]) => text).join(' '), words: words.map(([text, x0, x1]) => ({ text, x0, x1, y0: y, y1: y + 10, top: y, bottom: y + 10 })) });

/** Senses set over three lines, the last word at the left margin. */
const LAYER: readonly LayerLine[] = [
  line(100, [['Senses', 40, 80], ['Darkvision', 90, 150], ['60', 155, 170]]),
  line(112, [['ft.,', 40, 60], ['Tremorsense', 65, 130], ['30', 135, 150]]),
  line(124, [['ft.', 40, 55]]),
];

/** Page 1 of a book whose Ogre stands there, armed to point at its value `key` (its senses), with every word of its text layer. */
function armed(key = 'senses', layer = LAYER): { host: HTMLElement; fix: ReturnType<typeof vi.fn> } {
  const draft = draftOf(bookPdf('abc', 'Deep Dwellers.pdf', 4), [fiveE(1, 'Ogre')], { templateId: 'builtin:5e-2024-monster', createMode: 'with', folder: 'B' });
  const fix = vi.fn(async () => undefined);
  const { session } = sessionStandIn({
    document: { info: { pageCount: 4 }, pageSize: () => PAGE, cachedPageImage: () => null, pageImage: () => new Promise(() => undefined) },
    atlas: { subscribe: () => () => undefined, getSnapshot: () => null },
    reader: memoryReader(draft.pdf),
  }, { state: { step: 'book', draft, template: bookTemplate(draft) }, extraction: { teacher: { fix, resume: vi.fn(async () => undefined) }, teaches: true, book: { edit: () => undefined } } });
  const words = new WordCache(async () => layer);
  const point: ViewerAction = { type: 'point', statblockId: draft.statblocks[0]?.id ?? '', key };
  function Book(): React.JSX.Element {
    const [viewer, dispatch] = useReducer(viewerReducer, viewerReducer(initialViewer(1, 'single'), point));
    const view = useMemo(() => ({ viewer, dispatch, drawn: () => undefined, art, keys: new ScanKeys(), words }), [viewer]);
    const page = React.createElement(PageView, { page: 1, width: PAGE.width, height: PAGE.height, scale: 1, base: 1, onEmptyPress: () => undefined });
    return React.createElement(PagesProvider, { value: { viewer, dispatch }, children: React.createElement(BookViewProvider, { value: view, children: page }) });
  }
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  // Every element is measured as the page is, but the armed value's own card, which stands off the words dragged here.
  const measured = (left: number): DOMRect => ({ left, top: 0, right: left + PAGE.width, bottom: PAGE.height, x: left, y: 0, width: PAGE.width, height: PAGE.height, toJSON: () => ({}) });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return measured(this.classList.contains('asi-value-card') ? PAGE.width * 2 : 0);
  });
  Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', { configurable: true, value: () => undefined });
  unloadAfterTest(() => {
    root.unmount();
    host.remove();
    vi.restoreAllMocks();
  });
  act(() => root.render(React.createElement(PanelProvider, { value: panelOf(session, { settings: { setPageLayout: () => undefined } as unknown as ImporterSettings }), children: React.createElement(Book) })));
  return { host, fix };
}

async function drag(host: HTMLElement, from: readonly [number, number], to: readonly [number, number]): Promise<void> {
  const page = host.querySelector('.asi-book-page');
  // The page's words come from the text layer once it is armed.
  await act(async () => { await Promise.resolve(); });
  const at = (type: string, [x, y]: readonly [number, number]): void => act(() => { page?.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y })); });
  at('pointerdown', from);
  at('pointermove', to);
  at('pointerup', to);
}

describe('a click on a card over the words of the value armed for pointing', () => {
  /** A card over the whole page: every element is measured as the page is. */
  const covered = (host: HTMLElement): void => {
    const card = document.createElement('div');
    card.className = 'asi-teach-card';
    host.querySelector('.asi-book-page')?.append(card);
  };

  it('takes the word clicked on where no card stands over it', async () => {
    const { host, fix } = armed();
    await drag(host, [120, 105], [120, 105]);
    expect(fix.mock.calls.map(([each]) => (each as { value: { words: { text: string }[] } }).value.words.map((word) => word.text))).toEqual([['Darkvision']]);
  });

  it('takes no word the card hides and leaves the page armed, while a drag begun on the card, a short one over one word too, takes the words it covers', async () => {
    const { host, fix } = armed();
    covered(host);
    await drag(host, [120, 105], [120, 105]);
    expect([fix.mock.calls.length, host.querySelector('.asi-book-page')?.getAttribute('data-drawing')]).toEqual([0, 'point']);
    await drag(host, [88, 103], [172, 108]);
    expect(fix.mock.calls.map(([each]) => (each as { value: { words: { text: string }[] } }).value.words.map((word) => word.text))).toEqual([['Darkvision', '60']]);
    const short = armed();
    covered(short.host);
    await drag(short.host, [156, 103], [169, 107]);
    expect(short.fix.mock.calls.map(([each]) => (each as { value: { words: { text: string }[] } }).value.words.map((word) => word.text))).toEqual([['60']]);
  });

  /** A card of its own size, over "Darkvision" and the left of "60" (155 to 170 across, 100 to 110 down). */
  const card = (host: HTMLElement): void => {
    const own = document.createElement('div');
    own.className = 'asi-teach-card';
    host.querySelector('.asi-book-page')?.append(own);
    const box = { left: 85, top: 95, right: 158, bottom: 115 };
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement): DOMRect {
      // The armed value's own card stands off the words dragged here, as in `armed`.
      const aside = this.classList.contains('asi-value-card') ? PAGE.width * 2 : 0;
      const [left, top, right, bottom] = this === own ? [box.left, box.top, box.right, box.bottom] : [aside, 0, aside + PAGE.width, PAGE.height];
      return { left, top, right, bottom, x: left, y: top, width: right - left, height: bottom - top, toJSON: () => ({}) };
    });
  };
  const taken = (fix: ReturnType<typeof vi.fn>): string[][] => fix.mock.calls.map(([each]) => (each as { value: { words: { text: string }[] } }).value.words.map((word) => word.text));

  it('takes the words of a drag begun on a card that moved three points or more, though it ends beside the card', async () => {
    const { host, fix } = armed();
    card(host);
    await drag(host, [156, 105], [166, 106]);
    expect(taken(fix)).toEqual([['60']]);
  });

  it('judges a press by where it began, not where it is let go: begun beside the card it takes the word, begun on it it takes none', async () => {
    const beside = armed();
    card(beside.host);
    await drag(beside.host, [160, 105], [157.5, 105]);
    const on = armed();
    card(on.host);
    await drag(on.host, [157, 105], [159.5, 105]);
    expect([taken(beside.fix), taken(on.fix)]).toEqual([[['60']], []]);
  });
});

describe('a drag that takes no word of the value armed for pointing', () => {
  it('says there is no text there, from the left edge of a wrapped value\'s first word down to its last word at the margin', async () => {
    const { host, fix } = armed();
    await drag(host, [38, 104], [37, 128]);
    expect([fix.mock.calls.length, host.querySelector('.asi-value-card .asi-teach-card__question')?.textContent ?? null]).toEqual([0, 'No text there. Type it:']);
  });
});

describe('a drag over words that do not fit the value armed for pointing', () => {
  it('asks on the card to type the value and teaches nothing until it is typed, then the value typed', async () => {
    // Another field's label and value stand before the initiative, a number.
    const { host, fix } = armed('initiative', [line(100, [['AC', 40, 55], ['9', 60, 66], ['Initiative', 70, 120], ['−2', 125, 140]])]);
    await drag(host, [38, 103], [142, 108]);
    const input = host.querySelector<HTMLInputElement>('.asi-value-card__input');
    expect([fix.mock.calls.length, host.querySelector('.asi-value-card .asi-teach-card__question')?.textContent, input?.value]).toEqual([0, 'The page reads “AC 9 Initiative −2” here. Type the value:', 'AC 9 Initiative −2']);
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, '-2');
      input?.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => { input?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    expect(fix.mock.calls.map(([each]) => [(each as { key: string }).key, (each as { value: unknown }).value])).toEqual([['initiative', { kind: 'typed', text: '-2' }]]);
  });
});
