import React, { act, useReducer } from 'react';
import { createRoot } from 'react-dom/client';
import '../support/obsidianDom';
import type { Highlight } from '../../src/read/readerTypes';
import type { PageLayout } from '../../src/read/spreads';
import { BitmapCanvas } from '../../src/ui/common/BitmapCanvas';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { PagesProvider } from '../../src/ui/read/PagesContext';
import { PageTurnProvider } from '../../src/ui/read/PageTurnContext';
import { SpreadView, type PageSlot } from '../../src/ui/read/SpreadView';
import { usePageRender } from '../../src/ui/read/useScanRender';
import { initialViewer, viewerReducer, type ViewerAction } from '../../src/ui/scan/book/viewerState';
import type { PageBitmap } from '../../src/worker/protocol';
import { panelOf } from '../support/panelStandIn';
import { sessionStandIn } from '../support/sessionStandIn';
import { memoryReader } from '../read/readerFixtures';
import { newReaderRecord } from '../../src/read/readerRecord';
import { bookPdf } from '../scanJob/scanFixtures';

Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);

/** A page in points, and the size its picture is drawn at. */
export const PAGE = { width: 612, height: 792 };
const PICTURE = { width: 1224, height: 1584 };
const PAPER = '#f4efe4';
const INK = '#2a2622';

/** A pseudo-random number from `seed`, the same each run. */
function noise(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

/** A book's page as a picture: a running head, a heading, two columns of text lines, a box and the page's number, unlike every other page. */
async function bookPage(page: number, paper: string): Promise<PageBitmap> {
  const canvas = new OffscreenCanvas(PICTURE.width, PICTURE.height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('no canvas');
  context.fillStyle = paper;
  context.fillRect(0, 0, PICTURE.width, PICTURE.height);
  context.fillStyle = INK;
  context.font = 'italic 26px Georgia, serif';
  context.fillText(page % 2 ? 'Bestiary' : 'Chapter Three', page % 2 ? 110 : PICTURE.width - 300, 80);
  context.font = 'bold 64px Georgia, serif';
  context.fillText(['Wyrmling', 'Barrow Wight', 'Mire Hag', 'Ash Golem', 'Gloom Stalker', 'Salt Wraith', 'Thorn Drake', 'Cave Troll'][page % 8] ?? '', 110, 200);
  const columns = [110, PICTURE.width / 2 + 30];
  for (const [index, left] of columns.entries()) {
    let y = 270 + (index === 0 && page % 3 === 0 ? 360 : 0);
    if (index === 0 && page % 3 === 0) {
      context.strokeStyle = INK;
      context.lineWidth = 3;
      context.strokeRect(left, 250, PICTURE.width / 2 - 170, 320);
      context.fillStyle = '#d9cdb4';
      context.fillRect(left + 4, 254, PICTURE.width / 2 - 178, 312);
      context.fillStyle = INK;
    }
    for (let line = 0; y < PICTURE.height - 160; line++) {
      const seed = page * 1000 + index * 100 + line;
      const paragraphEnd = noise(seed) < 0.12;
      const width = (PICTURE.width / 2 - 170) * (paragraphEnd ? 0.3 + noise(seed + 7) * 0.5 : 0.94 + noise(seed + 3) * 0.06);
      let x = left;
      while (x < left + width) {
        const word = 18 + noise(seed * 3 + x) * 70;
        context.globalAlpha = 0.78;
        context.fillRect(x, y, Math.min(word, left + width - x), 11);
        x += word + 10;
      }
      context.globalAlpha = 1;
      y += paragraphEnd ? 42 : 30;
    }
  }
  context.font = '28px Georgia, serif';
  context.fillText(String(page + 1), page % 2 ? 110 : PICTURE.width - 140, PICTURE.height - 70);
  return { width: PICTURE.width, height: PICTURE.height, bitmap: await createImageBitmap(canvas), rgba: null };
}

function Page({ page, width, height, scale, base }: PageSlot): React.JSX.Element {
  const bitmap = usePageRender(page, scale, base)?.bitmap ?? null;
  // Drawn as the reader draws a page (`ReaderPage`): its canvas hidden until its picture is drawn, and the page not
  // drawn until then for a flight that waits on it.
  return React.createElement('div', { className: 'asi-book-page asi-reader-page', style: { width, height } }, React.createElement(BitmapCanvas, { bitmap, className: 'asi-book-page__canvas asi-region__canvas' }));
}

export interface TurnScene {
  readonly root: HTMLElement;
  readonly dispatch: (action: ViewerAction) => void;
  readonly unmount: () => void;
}

export interface MountedSpread {
  readonly dispatch: (action: ViewerAction) => void;
  readonly unmount: () => void;
}

/** The pictures of a book's first `count` pages. */
/** `count` pages of a book on `paper`, warm by default, as most books' are. */
export function bookPages(count: number, paper = PAPER): Promise<PageBitmap[]> {
  return Promise.all(Array.from({ length: count }, (_, page) => bookPage(page, paper)));
}

export interface SpreadOptions {
  readonly layout: PageLayout;
  readonly page: number;
  readonly pageCount?: number;
  /** The pages' pictures, drawn ahead; without them the spread draws them first. */
  readonly bitmaps?: readonly PageBitmap[];
  /** The pages render only this long after the spread mounts, as a large book's first pages do. */
  readonly readyAfter?: number;
  /** The book's highlights, as its reader keeps them. */
  readonly highlights?: readonly Highlight[];
  /** The book's bookmarked pages, as its reader keeps them. */
  readonly bookmarks?: readonly number[];
}

/** The real spread of a book of `pageCount` pages open at `page`, its renders at hand, turning with a leaf, drawn into `into`. */
export async function mountSpread(into: HTMLElement, options: SpreadOptions): Promise<MountedSpread> {
  const pageCount = options.pageCount ?? 8;
  const bitmaps = options.bitmaps ?? await bookPages(pageCount);
  const ready = performance.now() + (options.readyAfter ?? 0);
  const late = (): number => Math.max(0, ready - performance.now());
  Object.defineProperty(HTMLElement.prototype, 'win', { configurable: true, get: () => window });
  const pdf = bookPdf('a'.repeat(64), 'Book.pdf', pageCount);
  const { session } = sessionStandIn({
    document: {
      info: { pageCount },
      pageSize: () => PAGE,
      cachedPageImage: (page: number) => (late() > 0 ? null : (bitmaps[page] ?? null)),
      pageImage: (page: number) => new Promise((done) => setTimeout(() => done(bitmaps[page]), late())),
    },
    reader: memoryReader(pdf, { ...newReaderRecord(pdf), highlights: [...(options.highlights ?? [])], bookmarks: [...(options.bookmarks ?? [])] }),
  });
  let send: (action: ViewerAction) => void = () => undefined;
  function Book(): React.JSX.Element {
    const [viewer, dispatch] = useReducer(viewerReducer, undefined, () => initialViewer(options.page, options.layout));
    send = dispatch;
    const view = React.createElement(SpreadView, { renderPage: (slot) => React.createElement(Page, slot) });
    const turns = React.createElement(PageTurnProvider, { value: { animate: true, sounds: null }, children: view });
    return React.createElement(PagesProvider, { value: { viewer, dispatch }, children: turns });
  }
  const react = createRoot(into);
  act(() => react.render(React.createElement(PanelProvider, { value: panelOf(session), children: React.createElement(Book) })));
  // The room is measured after the first layout, and the pages drawn once it is.
  for (let at = 0; at < 3; at++) await act(async () => new Promise<void>((done) => requestAnimationFrame(() => done())));
  return { dispatch: (action) => act(() => send(action)), unmount: () => act(() => react.unmount()) };
}

/** A book of `pageCount` pages open at `page` in a view `width` by `height`, its renders all at hand, turning with a leaf. */
export async function mountTurnScene(options: { layout: PageLayout; page: number; width: number; height: number; pageCount?: number }): Promise<TurnScene> {
  const root = document.createElement('div');
  root.className = 'asi-importer';
  root.style.cssText = `position: fixed; left: 0; top: 0; width: ${options.width}px; height: ${options.height}px; --background-primary: ${PAPER}; --background-secondary: #e9e6df; --shadow-s: 0 1px 2px rgb(0 0 0 / 12%), 0 3px 10px rgb(0 0 0 / 10%)`;
  const spread = root.appendChild(document.createElement('div'));
  spread.className = 'asi-book__spread';
  spread.style.cssText = 'width: 100%; height: 100%';
  document.body.append(root);
  const mounted = await mountSpread(spread, options);
  return {
    root,
    dispatch: mounted.dispatch,
    unmount: () => {
      mounted.unmount();
      root.remove();
    },
  };
}
