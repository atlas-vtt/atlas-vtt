import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import '../../styles/importer.scss';
import type { Rect } from '../../src/geometry/rect';
import { t } from '../../src/i18n';
import { bookmarkRibbon, type RibbonSide } from '../../src/read/bookmarkRibbon';
import { PanelProvider } from '../../src/ui/panel/PanelContext';
import { ScreenReader } from '../../src/ui/screen/ScreenReader';
import { box } from '../support/bookOnlyPanel';
import { panelOf } from '../support/panelStandIn';
import { near, screenPixels, type Rgb } from '../support/screenPixels';
import { openToolBook, THEMES, type Theme, type ToolBook } from '../support/toolBook';
import { PAGE } from './pageTurnScene';

/**
 * The bookmark ribbon on a bookmarked page: present in pixels on white and tinted paper in both themes, mirrored to
 * each page's outer top corner in a spread, notched at the foot, scaling across zooms, dropping in from the top edge
 * when set and retracting when removed (silent on arrival), passing pointer events through to the page under it,
 * absent from "Show to players" and token crops, and visible in floating, full, Zen and DM screen views.
 */

let book: ToolBook | null = null;
let extraCleanup: (() => void) | null = null;

beforeAll(async () => {
  await page.viewport(1280, 900);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
  Object.defineProperty(Element.prototype, 'setPointerCapture', { configurable: true, value: () => undefined });
});

afterEach(async () => {
  for (const animation of document.getAnimations()) animation.finish();
  extraCleanup?.();
  extraCleanup = null;
  await book?.unmount();
  book = null;
});

const settle = (ms = 400): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));
const isCrimson = ([red, green, blue]: Rgb): boolean => red > 80 && red - green > 45 && red - blue > 40 && Math.abs(green - blue) < 25;

function pageEl(root: ParentNode, at: number): HTMLElement {
  const found = root.querySelector<HTMLElement>(`.asi-reader-page[data-reader-page="${at}"]`);
  if (!found) throw new Error(`no page ${at}`);
  return found;
}

function onScreen(sheet: HTMLElement, x: number, y: number): [number, number] {
  const [left, top, right, bottom] = box(sheet);
  return [left + (x / PAGE.width) * (right - left), top + (y / PAGE.height) * (bottom - top)];
}

async function countCrimsonIn(sheet: HTMLElement, rect: Rect, step = 1): Promise<number> {
  const pixel = await screenPixels();
  const [x0, y0] = onScreen(sheet, rect[0], rect[1]);
  const [x1, y1] = onScreen(sheet, rect[2], rect[3]);
  let count = 0;
  for (let y = Math.ceil(y0); y < y1; y += step) {
    for (let x = Math.ceil(x0); x < x1; x += step) {
      if (isCrimson(pixel(x, y))) count++;
    }
  }
  return count;
}

async function bitmapPixels(bitmap: ImageBitmap): Promise<(x: number, y: number) => Rgb> {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no 2d context');
  ctx.drawImage(bitmap, 0, 0);
  const { data } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
  return (x, y) => {
    const i = (y * bitmap.width + x) * 4;
    return [data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0];
  };
}

describe('bookmark ribbon presence, notch, placement and zoom', () => {
  for (const [paperName, paper] of [['white', '#ffffff'], ['tinted', '#f4efe4']] as const) {
    for (const theme of ['dark', 'light'] as readonly Theme[]) {
      it(`reads clearly on ${paperName} paper in ${theme} theme, absent when unbookmarked and notched at its foot`, async () => {
        const opened = await openToolBook({ mode: 'floating', width: 1100, height: 760, page: 1, layout: 'spread', theme, paper });
        book = opened;
        await settle();
        const left = pageEl(opened.host, 1);
        const right = pageEl(opened.host, 2);
        const rLeft = bookmarkRibbon(PAGE, 'left');
        const rRight = bookmarkRibbon(PAGE, 'right');

        // Unbookmarked pages carry no crimson ribbon pixels on either corner.
        expect([await countCrimsonIn(left, rLeft.bounds), await countCrimsonIn(right, rRight.bounds)]).toEqual([0, 0]);

        // Bookmark both pages in the spread: each carries its own at its outer top corner.
        act(() => {
          opened.job.reader.edit({ type: 'toggleBookmark', page: 1 });
          opened.job.reader.edit({ type: 'toggleBookmark', page: 2 });
        });
        await settle(350);

        const pixel = await screenPixels();
        const sample = (sheet: HTMLElement, side: RibbonSide): { body: Rgb; notch: Rgb } => {
          const r = bookmarkRibbon(PAGE, side);
          const [bx, by] = onScreen(sheet, r.x + r.width / 2, r.height * 0.45);
          const [nx, ny] = onScreen(sheet, r.x + r.width / 2, r.height - 1.5);
          return { body: pixel(Math.round(bx), Math.round(by)), notch: pixel(Math.round(nx), Math.round(ny)) };
        };
        const sLeft = sample(left, 'left');
        const sRight = sample(right, 'right');
        expect([isCrimson(sLeft.body), isCrimson(sLeft.notch), isCrimson(sRight.body), isCrimson(sRight.notch)]).toEqual([true, false, true, false]);
        // Inner corners stay empty: left page has none at top-right, right page has none at top-left.
        expect([await countCrimsonIn(left, rRight.bounds, 2), await countCrimsonIn(right, rLeft.bounds, 2)]).toEqual([0, 0]);
      });
    }
  }

  it('scales proportionally with the page across zoom steps and sits top-right in single-page layout', async () => {
    const opened = await openToolBook({ mode: 'floating', width: 1100, height: 760, page: 1, layout: 'single', theme: 'dark', paper: '#ffffff' });
    book = opened;
    act(() => opened.job.reader.edit({ type: 'toggleBookmark', page: 1 }));
    await settle(350);

    const measure = (): { pageW: number; ribbonW: number; side: string | null } => {
      const sheet = pageEl(opened.host, 1);
      const mark = sheet.querySelector<SVGSVGElement>('.asi-bookmark-ribbon__mark');
      if (!mark) throw new Error('no ribbon mark');
      return { pageW: sheet.getBoundingClientRect().width, ribbonW: mark.getBoundingClientRect().width, side: sheet.querySelector('.asi-bookmark-ribbon')?.getAttribute('data-side') ?? null };
    };
    const at1 = measure();
    for (let step = 0; step < 3; step++) act(() => opened.host.querySelector<HTMLElement>(`.asi-reader-bar [aria-label="${t('book.zoomIn')}"]`)?.click());
    await settle(650);
    const atZoom = measure();

    expect(at1.side).toBe('right');
    expect(atZoom.pageW).toBeGreaterThan(at1.pageW * 1.4);
    expect(atZoom.ribbonW / atZoom.pageW).toBeCloseTo(at1.ribbonW / at1.pageW, 2);
  });
});

describe('bookmark ribbon motion and pointer pass-through', () => {
  it('drops down from the top edge when toggled on, stays clipped above y = 0, and retracts when removed', async () => {
    const opened = await openToolBook({ mode: 'floating', width: 1100, height: 760, page: 2, layout: 'single', theme: 'dark', paper: '#ffffff' });
    book = opened;
    await settle();
    const sheet = pageEl(opened.host, 2);
    const r = bookmarkRibbon(PAGE, 'right');

    act(() => opened.job.reader.edit({ type: 'toggleBookmark', page: 2 }));
    const mark = sheet.querySelector<SVGSVGElement>('.asi-bookmark-ribbon__mark');
    const anim = mark?.getAnimations()[0];
    if (!mark || !anim) throw new Error('expected drop animation');
    const duration = Number(anim.effect?.getTiming().duration ?? 220);

    const counts: number[] = [];
    for (const share of [0.15, 0.45, 1]) {
      anim.pause();
      anim.currentTime = duration * share;
      await new Promise((done) => requestAnimationFrame(() => done(undefined)));
      counts.push(await countCrimsonIn(sheet, r.bounds));
    }
    // Check that nothing of the ribbon ever bleeds above the page's top edge while animating.
    anim.currentTime = duration * 0.15;
    await new Promise((done) => requestAnimationFrame(() => done(undefined)));
    const pixel = await screenPixels();
    const [sx, sy] = onScreen(sheet, r.x + r.width / 2, 0);
    expect(isCrimson(pixel(Math.round(sx), Math.floor(sy) - 4))).toBe(false);
    expect([counts[0]! < counts[1]!, counts[1]! <= counts[2]!, counts[2]! > 60]).toEqual([true, true, true]);

    anim.finish();
    await settle(50);
    act(() => opened.job.reader.edit({ type: 'toggleBookmark', page: 2 }));
    const retract = sheet.querySelector('.asi-bookmark-ribbon__mark')?.getAnimations()[0];
    expect(retract).toBeDefined();
    retract?.finish();
    await settle(50);
    expect(sheet.querySelector('.asi-bookmark-ribbon')).toBeNull();
  });

  it('passes pointer events through to a highlight under the ribbon and keeps hit-testing off the ribbon', async () => {
    const opened = await openToolBook({ mode: 'floating', width: 1100, height: 760, page: 2, layout: 'single', theme: 'dark', paper: '#ffffff' });
    book = opened;
    const r = bookmarkRibbon(PAGE, 'right');
    const underRect: Rect = [r.x - 10, 8, r.x + r.width + 10, r.height - r.notch];
    act(() => {
      opened.job.reader.edit({ type: 'toggleBookmark', page: 2 });
      opened.job.reader.edit({ type: 'highlight', highlight: { id: 'under-ribbon', page: 2, rects: [underRect], text: 'Header under ribbon', color: 'yellow', createdAt: 1 } });
    });
    await settle(350);

    const sheet = pageEl(opened.host, 2);
    const [left, top] = box(sheet);
    const [sx, sy] = onScreen(sheet, r.x + r.width / 2, (underRect[1] + underRect[3]) / 2);
    const hit = document.elementsFromPoint(sx, sy);
    expect(hit.some((el) => el.classList.contains('asi-bookmark-ribbon') || el.classList.contains('asi-bookmark-ribbon__mark'))).toBe(false);

    await userEvent.click(sheet, { position: { x: sx - left, y: sy - top } });
    await settle(200);
    expect(opened.host.querySelector('.asi-reader-popover')).not.toBeNull();
  });
});

describe('bookmark ribbon exclusion from exports and presence across modes', () => {
  it('is absent from both "Show to players" handouts and token crops covering the ribbon', async () => {
    const opened = await openToolBook({ mode: 'floating', width: 1100, height: 760, page: 3, layout: 'spread', theme: 'dark', paper: '#ffffff' });
    book = opened;
    act(() => opened.job.reader.edit({ type: 'toggleBookmark', page: 3 }));
    await settle(350);

    const sheet = pageEl(opened.host, 3);
    const r = bookmarkRibbon(PAGE, 'left');
    expect(await countCrimsonIn(sheet, r.bounds)).toBeGreaterThan(40);

    // 1. "Show to players" over the exact ribbon region.
    act(() => opened.host.querySelector<HTMLButtonElement>(`.asi-reader-tools [aria-label="${t('reader.tool.show')}"]`)?.click());
    await settle(100);
    const layer = opened.host.querySelector<HTMLElement>('.asi-show-layer');
    if (!layer) throw new Error('no show layer');
    const area: Rect = [Math.max(4, r.x - 12), 2, r.x + r.width + 20, r.height + 24];
    const [x0, y0] = onScreen(sheet, area[0], area[1]);
    const [x1, y1] = onScreen(sheet, area[2], area[3]);
    act(() => {
      layer.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, clientX: x0, clientY: y0 }));
      layer.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 1, clientX: x1, clientY: y1 }));
      layer.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 1, clientX: x1, clientY: y1 }));
    });
    await settle(100);
    act(() => opened.host.querySelector<HTMLButtonElement>('.asi-show-area__show')?.click());
    await act(async () => {
      for (let tries = 0; tries < 100 && opened.shown.length === 0; tries++) await new Promise((done) => setTimeout(done, 20));
    });
    const handoutBmp = await createImageBitmap(new Blob([opened.shown[0]!.image]));
    const handoutPx = await bitmapPixels(handoutBmp);
    let handoutCrimson = 0;
    for (let y = 0; y < handoutBmp.height; y += 2) for (let x = 0; x < handoutBmp.width; x += 2) if (isCrimson(handoutPx(x, y))) handoutCrimson++;
    expect(handoutCrimson).toBe(0);

    // 2. Token crop covering the exact ribbon region.
    act(() => opened.host.querySelector<HTMLButtonElement>(`.asi-reader-tools [aria-label="${t('reader.tool.tokens')}"]`)?.click());
    await settle(100);
    const cropSide = Math.ceil(r.height + 24);
    const cropRect: Rect = [Math.max(0, r.x - 10), 0, Math.max(0, r.x - 10) + cropSide, cropSide];
    act(() => opened.job.tokens?.book.edit({ type: 'addToken', crop: { page: 3, rect: cropRect }, name: 'Corner Crop' }));
    const token = opened.job.tokens?.store.getState().draft?.tokens.find((each) => each.name === 'Corner Crop');
    if (!token) throw new Error('no token');
    opened.job.tokenPictures.want(token, 160);
    for (let tries = 0; tries < 100 && !opened.job.tokenPictures.picture(token.id); tries++) await settle(20);
    const tokenBmp = opened.job.tokenPictures.picture(token.id);
    if (!tokenBmp) throw new Error('no token picture');
    const tokenPx = await bitmapPixels(tokenBmp);
    let tokenCrimson = 0;
    for (let y = 0; y < tokenBmp.height; y += 2) for (let x = 0; x < tokenBmp.width; x += 2) if (isCrimson(tokenPx(x, y))) tokenCrimson++;
    expect(tokenCrimson).toBe(0);
    // Where the ribbon's upper body lies on the page, the token crop shows clean white paper.
    const bodyX = Math.round(((r.x + r.width / 2 - cropRect[0]) / cropSide) * tokenBmp.width);
    const bodyY = Math.round(((r.height * 0.35 - cropRect[1]) / cropSide) * tokenBmp.height);
    expect(near(tokenPx(bodyX, bodyY), [255, 255, 255], 12)).toBe(true);
  });

  it('shows in full size, Zen mode (idle), and DM screen', async () => {
    for (const options of [
      { mode: 'full' as const, bookOnly: false },
      { mode: 'floating' as const, bookOnly: true },
    ]) {
      const opened = await openToolBook({ ...options, width: 1100, height: 760, page: 2, layout: 'single', theme: 'dark', paper: '#f4efe4' });
      book = opened;
      if (options.bookOnly) opened.host.setAttribute('data-atlas-panel-idle', '');
      act(() => opened.job.reader.edit({ type: 'toggleBookmark', page: 2 }));
      await settle(350);
      expect(await countCrimsonIn(pageEl(opened.host, 2), bookmarkRibbon(PAGE, 'right').bounds)).toBeGreaterThan(40);
      await opened.unmount();
      book = null;
    }

    // DM screen (`ScreenReader`).
    const opened = await openToolBook({ mode: 'floating', width: 640, height: 520, page: 2, layout: 'single', theme: 'dark', paper: '#f4efe4' });
    book = opened;
    act(() => opened.job.reader.edit({ type: 'toggleBookmark', page: 2 }));
    const boxEl = document.body.appendChild(document.createElement('div'));
    boxEl.className = 'asi-importer';
    boxEl.style.cssText = `${THEMES.dark} position: fixed; left: 20px; top: 20px; width: 460px; height: 560px; z-index: 999;`;
    const screenRoot = createRoot(boxEl);
    extraCleanup = () => {
      act(() => screenRoot.unmount());
      boxEl.remove();
    };
    act(() => {
      screenRoot.render(
        React.createElement(PanelProvider, {
          value: panelOf(opened.job, { settings: opened.settings, keys: opened.keys }),
          children: React.createElement(ScreenReader, { width: 460, zoom: null, onZoom: () => undefined }),
        }),
      );
    });
    await settle(500);
    const screenPage = pageEl(boxEl, 2);
    expect(await countCrimsonIn(screenPage, bookmarkRibbon(PAGE, 'right').bounds)).toBeGreaterThan(20);
  });
});
