import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from 'obsidian';
import type { PanelHandle, PanelOptions } from '../../src/panels/LayerPanel';
import { CoverPictures } from '../../src/panels/flight/coverPictures';
import { PanelLayer } from '../../src/panels/PanelLayer';
import { PANEL_PREFS_KEY } from '../../src/panels/panelPrefs';
import type { Rect } from '../../src/panels/panelGeometry';
import type { Highlight } from '../../src/read/readerTypes';
import { spreadShape } from '../../src/ui/read/spreadShape';
import type { PageBitmap } from '../../src/worker/protocol';
import { mountSpread, PAGE as READER_PAGE } from '../ui/pageTurnScene';
import { THEME } from './bookOnlyPanel';
import './obsidianDom';

/**
 * A book's flights in a browser, for the importer's stylesheet and the real panel layer: an Atlas view drawn as a map,
 * Atlas's asset manager as a window of book covers over it that fades as a book opens, and books whose page shows
 * their cover as its first page once drawn.
 */

/** A cover drawn as a book's: a light one, or a dark one. */
export function drawnCover(tone: 'light' | 'dark'): string {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 414;
  const pen = canvas.getContext('2d')!;
  const [paper, ink, accent] = tone === 'light' ? ['#efe4c8', '#3b2a1a', '#8c2f1e'] : ['#142420', '#d9b45a', '#6b8f7a'];
  pen.fillStyle = paper;
  pen.fillRect(0, 0, 320, 414);
  const grain = pen.createRadialGradient(160, 180, 20, 160, 207, 300);
  grain.addColorStop(0, 'rgba(255,255,255,0.10)');
  grain.addColorStop(1, 'rgba(0,0,0,0.28)');
  pen.fillStyle = grain;
  pen.fillRect(0, 0, 320, 414);
  pen.strokeStyle = ink;
  pen.lineWidth = 3;
  pen.strokeRect(16, 16, 288, 382);
  pen.lineWidth = 1;
  pen.strokeRect(24, 24, 272, 366);
  pen.fillStyle = accent;
  pen.beginPath();
  pen.arc(160, 210, 62, 0, Math.PI * 2);
  pen.fill();
  pen.strokeStyle = ink;
  pen.lineWidth = 2;
  pen.beginPath();
  pen.moveTo(160, 160);
  pen.lineTo(200, 250);
  pen.lineTo(120, 250);
  pen.closePath();
  pen.stroke();
  pen.fillStyle = ink;
  pen.textAlign = 'center';
  pen.font = 'bold 30px Georgia, serif';
  pen.fillText(tone === 'light' ? 'THE SALT' : 'WYRMWOOD', 160, 92);
  pen.fillText(tone === 'light' ? 'MARSH CODEX' : 'ALMANAC', 160, 128);
  pen.font = 'italic 15px Georgia, serif';
  pen.fillText(tone === 'light' ? 'a field guide to the fens' : 'beasts of the deep wood', 160, 330);
  return canvas.toDataURL('image/png');
}

const MAP = [
  'position: fixed; inset: 0; overflow: hidden;',
  'background-color: #c9b58a;',
  'background-image: linear-gradient(rgba(60,40,20,0.22) 1px, transparent 1px), linear-gradient(90deg, rgba(60,40,20,0.22) 1px, transparent 1px),',
  'radial-gradient(circle at 30% 40%, rgba(255,255,255,0.18), transparent 55%), radial-gradient(circle at 75% 70%, rgba(60,30,10,0.25), transparent 50%);',
  'background-size: 50px 50px, 50px 50px, 100% 100%, 100% 100%;',
].join(' ');

/** Rooms and walls drawn on the map. */
function rooms(map: HTMLElement): void {
  for (const [x, y, w, h] of [[150, 100, 350, 250], [600, 150, 300, 400], [1000, 80, 400, 300], [200, 500, 450, 350], [950, 500, 420, 380]] as const) {
    const room = map.createDiv();
    room.style.cssText = `position: absolute; left: ${x}px; top: ${y}px; width: ${w}px; height: ${h}px; background: #a8916a; border: 8px solid #3d2f22; box-shadow: inset 0 0 30px rgba(0,0,0,0.35)`;
  }
}

/** Atlas's asset manager on its Books tab: a window of covers over the view, fading as a book opens. */
function assetManager(covers: readonly string[]): { window: HTMLElement; cards: HTMLElement[]; fade: () => void } {
  const backdrop = document.body.createDiv();
  backdrop.style.cssText = 'position: fixed; inset: 0; z-index: 200; background: rgba(0,0,0,0.38); transition: opacity 180ms cubic-bezier(0.23,1,0.32,1)';
  const window = backdrop.createDiv();
  window.style.cssText = 'position: absolute; left: 160px; top: 110px; width: 1180px; height: 760px; border-radius: 14px; background: var(--background-primary); box-shadow: 0 20px 60px rgba(0,0,0,0.5); border: 1px solid #333; padding: 64px 32px 32px; box-sizing: border-box; display: grid; grid-template-columns: repeat(5, 170px); gap: 40px; align-content: start';
  const cards = covers.map((cover) => {
    const card = window.createDiv();
    card.style.cssText = 'padding: 4px; border-radius: 12px';
    const thumb = card.createDiv({ cls: 'atlas-asset-card-thumb' });
    thumb.style.cssText = `aspect-ratio: 320 / 414; border-radius: 8px; overflow: hidden; background: url(${cover}) center / cover`;
    return thumb;
  });
  return { window: backdrop, cards, fade: () => { backdrop.style.opacity = '0'; } };
}

/** How a stage's book opens: on one page, on its first spread, on a spread that does not hold its cover, or on its last page alone on the left. */
export type StageLayout = 'single' | 'first' | 'spread' | 'last';

/** The stage's page, and the spine between two. */
const PAGE = { width: 320, height: 414 } as const;
const SPINE = 4;

export interface Stage {
  readonly app: App;
  readonly layer: PanelLayer;
  readonly host: HTMLElement;
  readonly pictures: CoverPictures;
  readonly covers: { readonly light: string; readonly dark: string };
  readonly cards: HTMLElement[];
  /**
   * A book whose page shows its cover as its first page once drawn, `drawAfter` ms after it mounts: on one page, on its
   * first spread (the first page alone on the right), or on a spread further in, whose two pages are plain paper.
   */
  book(key: string, cover: string, options?: { bookOnly?: boolean; drawAfter?: number; layout?: StageLayout; renderMs?: number }): PanelOptions & { handle: () => PanelHandle | null };
  /** A book whose page is the real reader's spread, open at `page` on one page or two, its pages `bitmaps`, drawn `readyAfter` ms after it mounts. */
  readerBook(key: string, cover: string, options: ReaderBook): PanelOptions & { handle: () => PanelHandle | null };
}

export interface ReaderBook {
  readonly layout: 'single' | 'spread';
  readonly page: number;
  readonly bitmaps: readonly PageBitmap[];
  readonly bookOnly?: boolean;
  readonly readyAfter?: number;
  /** Its page asks for the whole view as it mounts, as a book kept over the whole view does. */
  readonly full?: boolean;
  /** The book's highlights, as its reader keeps them. */
  readonly highlights?: readonly Highlight[];
  /** The book's bookmarked pages, as its reader keeps them. */
  readonly bookmarks?: readonly number[];
}

/** The stage at 1500 by 1000, its device having left its last panel floating at `rect`. */
export function stage(rect: Rect, withManager = true): Stage {
  document.body.style.cssText = `${THEME} margin: 0; --radius-m: 8px;`;
  const map = document.body.createDiv();
  map.style.cssText = MAP;
  rooms(map);
  const host = map.createDiv();
  host.style.cssText = 'position: absolute; inset: 0; pointer-events: none';
  const covers = { light: drawnCover('light'), dark: drawnCover('dark') };
  const manager = withManager ? assetManager([covers.dark, covers.light, covers.dark, covers.light, covers.light, covers.dark, covers.light, covers.dark]) : null;
  const app = new App();
  app.workspace = { on: () => ({}), offref: () => undefined } as unknown as App['workspace'];
  app.saveLocalStorage(PANEL_PREFS_KEY, { mode: 'floating', rect, shapedHeight: rect.height });
  const pictures = new CoverPictures();
  const layer = new PanelLayer(app, { el: host, onGone: () => () => undefined, setModal: () => undefined }, { beforeShow: () => manager?.fade(), seen: () => undefined, onGone: () => undefined, pictures });
  return {
    app, layer, host, pictures, covers, cards: manager?.cards ?? [],
    readerBook: (key, cover, { layout, page, bitmaps, bookOnly = false, readyAfter = 0, full = false, highlights = [], bookmarks = [] }) => {
      let handle: PanelHandle | null = null;
      return {
        key, label: () => key, cover: () => cover, onClose: () => undefined, handle: () => handle,
        mount: (into, panel) => {
          handle = panel;
          into.classList.add('asi-importer', 'asi-view');
          into.innerHTML = shell(bookOnly, layout === 'single' ? 'single' : 'spread');
          const area = into.querySelector<HTMLElement>('.asi-reader__spread')!;
          area.replaceChildren();
          const shape = spreadShape(READER_PAGE, layout);
          if (bookOnly && shape) queueMicrotask(() => panel.setShape(shape));
          if (full) queueMicrotask(() => panel.setMode('full'));
          const mounted = mountSpread(area, { layout, page, pageCount: bitmaps.length, bitmaps, readyAfter, highlights, bookmarks });
          return () => void mounted.then((spread) => spread.unmount());
        },
      };
    },
    book: (key, cover, { bookOnly = false, drawAfter = 0, layout = 'single', renderMs = 0 } = {}) => {
      let handle: PanelHandle | null = null;
      return {
        key, label: () => key, cover: () => cover, onClose: () => undefined, handle: () => handle,
        mount: (into, panel) => {
          handle = panel;
          into.classList.add('asi-importer', 'asi-view');
          into.innerHTML = shell(bookOnly, layout);
          // A page whose first render takes `renderMs`, as a book's reader does, rendered as its panel mounts it.
          if (renderMs > 0) createRoot(into.createDiv()).render(React.createElement(Busy, { ms: renderMs }));
          const across = layout === 'single' ? 1 : 2;
          const spine = across === 2 ? SPINE : 0;
          const fit = (): void => {
            const spread = into.querySelector<HTMLElement>('.asi-book-spread')!;
            const scale = Math.min((spread.clientWidth - spine) / (across * PAGE.width), spread.clientHeight / PAGE.height);
            const [width, height] = [PAGE.width * scale, PAGE.height * scale];
            Object.assign(into.querySelector<HTMLElement>('.asi-book-spread__pages')!.style, { width: `${across * width + spine}px`, height: `${height}px` });
            into.querySelector<HTMLElement>('.asi-book-spread__layer')!.style.gap = `${spine}px`;
            for (const each of into.querySelectorAll<HTMLElement>('.asi-book-slot, .asi-book-page')) Object.assign(each.style, { width: `${width}px`, height: `${height}px` });
          };
          const draw = (): void => {
            for (const page of into.querySelectorAll<HTMLElement>('.asi-book-page')) {
              page.querySelector('.asi-book-page__placeholder')?.remove();
              page.style.background = layout === 'first' || layout === 'single' ? `url(${cover}) center / cover` : '#f2ede1';
            }
          };
          // As the book's own root renders after the panel mounted it.
          queueMicrotask(() => {
            if (bookOnly) panel.setShape(across === 2 ? { ratio: (2 * PAGE.width) / PAGE.height, gap: SPINE } : { ratio: PAGE.width / PAGE.height, gap: 0 });
            requestAnimationFrame(fit);
          });
          if (drawAfter > 0) setTimeout(draw, drawAfter);
          else draw();
          return () => undefined;
        },
      };
    },
  };
}

/** A part of a page that takes `ms` to render. */
function Busy({ ms }: { ms: number }): null {
  const until = performance.now() + ms;
  while (performance.now() < until);
  return null;
}

const PAGE_SLOT = '<div class="asi-book-page"><div class="asi-book-page__placeholder"></div></div>';

/** The slots of a book open as `layout` lays it out. */
function slots(layout: StageLayout): string {
  if (layout === 'single') return `<div class="asi-book-slot" data-side="single">${PAGE_SLOT}</div>`;
  return `<div class="asi-book-slot" data-side="left">${layout === 'first' ? '' : PAGE_SLOT}</div><div class="asi-book-slot" data-side="right">${layout === 'last' ? '' : PAGE_SLOT}</div>`;
}

function shell(bookOnly: boolean, layout: StageLayout): string {
  return `
    <div class="asi-scan asi-book-shell" data-reading data-panel="floating" ${bookOnly ? 'data-book-only' : ''}>
      <header class="asi-header asi-book-header" data-atlas-panel-drag="" data-atlas-panel-bar="header"><span class="asi-scan__file">A book</span></header>
      <div class="asi-scan__body">
        <div class="asi-reader">
          <div class="asi-book-bar asi-reader-bar" data-atlas-panel-bar="header"></div>
          <div class="asi-reader__main">
            <div class="asi-reader__spread">
              <div class="asi-book-spread" tabindex="-1">
                <div class="asi-book-spread__pages">
                  <div class="asi-book-spread__layer">
                    ${slots(layout)}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>`;
}

/** Every animation of the window paused at `ms` from its start: a flight held still at a moment of it. */
export function holdAt(ms: number): void {
  for (const animation of document.getAnimations()) {
    animation.pause();
    animation.currentTime = ms;
  }
}

/** The face of the flight under way, if any. */
export const face = (): HTMLElement | null => document.querySelector<HTMLElement>('.asi-flight');

/** How long the flight under way takes. */
export function flightMs(): number {
  const moving = face()?.getAnimations()[0];
  return Number(moving?.effect?.getTiming().duration ?? 0);
}

export const nextFrame = (): Promise<number> => new Promise((resolve) => requestAnimationFrame(resolve));

/** Until the page of the panel a flight brings in is mounted: once the flight's first frame is drawn (`mountBehindFlight`). */
export async function pageMounted(): Promise<void> {
  for (let tries = 0; tries < 200 && !document.querySelector('.asi-panel .asi-panel__host > *'); tries++) await nextFrame();
  await nextFrame();
}
