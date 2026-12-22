import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { act } from 'react';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { bookmarkRibbon, ribbonSide } from '../../src/read/bookmarkRibbon';
import { croppedPageSize, isCropActive } from '../../src/read/pageCrop';
import { loadMupdf, provideWasmModule } from '../../src/source/mupdfLoader';
import { cachedAutoCrop } from '../../src/ui/read/useBookCrop';
import { showArea } from '../../src/ui/show/handout';
import { box } from '../support/bookOnlyPanel';
import { inPageWorkers } from '../support/inPageWorkers';
import { compiledMupdf } from '../support/mupdfWasm';
import { sha256Of } from '../support/searchBook';
import { screenPixels, type Rgb } from '../support/screenPixels';
import { openToolBook, type ToolBook } from '../support/toolBook';
import { holdAt } from './turnViews';

/**
 * End-to-end browser verification of per-book margin cropping (Off / Auto / Custom) and Dark/Sepia
 * turning-leaf continuity: enlarged sharp text, exact text selection & highlight coordinates while cropped,
 * visible bookmark ribbon on cropped pages, persistence in `ReaderRecord`, and zero white flash on turning leaves.
 */

const PAGE_W = 400;
const PAGE_H = 500;

let book: ToolBook | null = null;
let marginPdf: { bytes: ArrayBuffer; sha256: string } | null = null;

async function pngBytes(width: number, height: number, draw: (ctx: OffscreenCanvasRenderingContext2D) => void): Promise<Uint8Array> {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  draw(ctx);
  return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
}

/** Builds a 6-page PDF with a full-bleed cover (page 0) and wide-margin interior pages (pages 1–5) on light parchment. */
async function makeWideMarginPdf(): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const parchment = await doc.embedPng(await pngBytes(80, 100, (ctx) => {
    ctx.fillStyle = '#fbf7ee';
    ctx.fillRect(0, 0, 80, 100);
  }));
  for (let i = 0; i < 6; i++) {
    const p = doc.addPage([PAGE_W, PAGE_H]);
    if (i === 0) {
      // Full-bleed cover: auto-crop must skip page 0
      p.drawRectangle({ x: 0, y: 0, width: PAGE_W, height: PAGE_H, color: rgb(0.18, 0.24, 0.36) });
      p.drawText('Cover Title', { x: 10, y: PAGE_H - 30, size: 22, font, color: rgb(0.95, 0.92, 0.84) });
    } else {
      // Full-page parchment background image (must be ignored by auto-crop, unlike naive white-trim)
      p.drawImage(parchment, { x: 0, y: 0, width: PAGE_W, height: PAGE_H });
      // Wide ~18% side margins (72..328) and ~16% top/bottom margins (80..420)
      p.drawText(`Chapter ${i} Heading`, { x: 76, y: PAGE_H - 102, size: 18, font, color: rgb(0.08, 0.08, 0.08) });
      p.drawText('Ancient ruins lie beyond the ridge', { x: 76, y: PAGE_H - 180, size: 14, font, color: rgb(0.1, 0.1, 0.1) });
      p.drawText(`Page ${i}`, { x: 180, y: 86, size: 11, font, color: rgb(0.2, 0.2, 0.2) });
    }
  }
  return (await doc.save({ useObjectStreams: false })).slice().buffer;
}

const settle = (ms = 350): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));
const frame = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => done()));
const lum = ([r, g, b]: Rgb): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const isCrimson = ([red, green, blue]: Rgb): boolean => red > 80 && red - green > 45 && red - blue > 40 && Math.abs(green - blue) < 25;

function canvasPaperStats(canvas: HTMLCanvasElement): { readonly median: Rgb; readonly maxLum: number } {
  const ctx = canvas.getContext('2d');
  if (!ctx || canvas.width === 0 || canvas.height === 0) throw new Error('empty canvas');
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  let maxLum = 0;
  const stepX = Math.max(1, Math.floor(canvas.width / 16));
  const stepY = Math.max(1, Math.floor(canvas.height / 32));
  for (let y = 0; y < canvas.height; y += stepY) {
    for (let x = 0; x < canvas.width; x += stepX) {
      const at = (y * canvas.width + x) * 4;
      const r = data[at]!;
      const g = data[at + 1]!;
      const b = data[at + 2]!;
      rs.push(r);
      gs.push(g);
      bs.push(b);
      maxLum = Math.max(maxLum, lum([r, g, b]));
    }
  }
  rs.sort((a, b) => a - b);
  gs.sort((a, b) => a - b);
  bs.sort((a, b) => a - b);
  const mid = Math.floor(rs.length / 2);
  return { median: [rs[mid] ?? 0, gs[mid] ?? 0, bs[mid] ?? 0], maxLum };
}

function radioInPopover(host: HTMLElement, label: string): HTMLButtonElement {
  const btn = [...host.querySelectorAll<HTMLButtonElement>('.asi-page-display__popover [role="radio"]')].find((each) => each.textContent === label);
  if (!btn) throw new Error(`no radio ${label}`);
  return btn;
}

/** Moves a slider's thumb to `value` from its minimum, one step per arrow key, as the keyboard does. */
function slideTo(thumb: HTMLElement, value: number): void {
  const press = (key: string): void => act(() => { thumb.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); });
  press('Home');
  for (let step = 0; step < value; step++) press('ArrowRight');
}

beforeAll(async () => {
  await page.viewport(1280, 900);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
  const compiled = await compiledMupdf();
  provideWasmModule(() => Promise.resolve(compiled));
  await Promise.all([import('mupdf'), loadMupdf()]);
  const bytes = await makeWideMarginPdf();
  marginPdf = { bytes, sha256: await sha256Of(bytes) };
}, 120_000);

afterEach(async () => {
  for (const animation of document.getAnimations()) animation.finish();
  await book?.unmount();
  book = null;
});

describe('persistent margin cropping and dark/sepia turning-leaf continuity', () => {
  it('enlarges text in Auto and Custom crop, keeps selection/highlight and bookmark ribbon exact, and persists in ReaderRecord', async () => {
    if (!marginPdf) throw new Error('no margin PDF');
    book = await openToolBook({ mode: 'floating', width: 920, height: 720, page: 1, layout: 'single', pdf: { ...marginPdf, workers: inPageWorkers() } });
    await settle(650);

    const sheet = (): HTMLElement => {
      const el = book!.host.querySelector<HTMLElement>('.asi-reader-page[data-reader-page="1"]');
      if (!el) throw new Error('no page 1');
      return el;
    };

    // Move pointer over page to mount the text layer so we can measure printed text span width
    act(() => sheet().dispatchEvent(new PointerEvent('pointermove', { bubbles: true })));
    await settle(450);

    const findSpan = (needle: string): HTMLElement => {
      const span = [...sheet().querySelectorAll<HTMLElement>('.asi-reader-text__span')].find((el) => el.textContent?.includes(needle));
      if (!span) throw new Error(`no span containing "${needle}"`);
      return span;
    };

    const beforeSpanBox = findSpan('Ancient ruins').getBoundingClientRect();
    const beforeCanvasW = sheet().querySelector<HTMLCanvasElement>('canvas.asi-book-page__canvas')!.width;

    // Open Page appearance popover -> Margins -> Auto
    const trigger = book.host.querySelector<HTMLButtonElement>(`.asi-reader-bar [aria-label="${t('reader.display.label')}"]`)!;
    act(() => trigger.click());
    await settle(250);
    act(() => radioInPopover(book!.host, t('reader.display.margins.auto')).click());
    await settle(700);

    expect(book.job.reader.store.getState().crop).toEqual({ mode: 'auto' });
    expect(sheet().hasAttribute('data-cropped')).toBe(true);

    const autoSpanBox = findSpan('Ancient ruins').getBoundingClientRect();
    const autoCanvasW = sheet().querySelector<HTMLCanvasElement>('canvas.asi-book-page__canvas')!.width;
    // Cropping wide margins significantly enlarges visible text on screen AND requests sharper bitmap pixels
    expect(autoSpanBox.width).toBeGreaterThan(beforeSpanBox.width * 1.15);
    expect(autoCanvasW).toBeGreaterThan(beforeCanvasW);

    // Close popover before testing ribbon & selection pixels
    act(() => book!.escape());
    await settle(200);

    // Bookmark page 1 while cropped -> ribbon must be visibly painted at outer top-right corner of visible cropped page
    act(() => book!.job.reader.edit({ type: 'toggleBookmark', page: 1 }));
    await settle(350);
    const detected = cachedAutoCrop(book.job.document);
    expect(detected && isCropActive(detected)).toBe(true);
    const pageBox = box(sheet());
    const croppedPts = croppedPageSize({ width: PAGE_W, height: PAGE_H }, detected!);
    const ribbon = bookmarkRibbon(croppedPts, ribbonSide({ layout: 'single', firstPagePaired: false }, 1));
    const rx = Math.round(pageBox[0] + ((ribbon.x + ribbon.width / 2) / croppedPts.width) * (pageBox[2] - pageBox[0]));
    const ry = Math.round(pageBox[1] + ((ribbon.height * 0.45) / croppedPts.height) * (pageBox[3] - pageBox[1]));
    const screen = await screenPixels();
    expect(isCrimson(screen(rx, ry)), `expected crimson ribbon at (${rx},${ry}), got ${JSON.stringify(screen(rx, ry))}`).toBe(true);

    // Select text on the cropped page and highlight it -> highlight SVG path must align tightly with the text span
    const targetSpan = findSpan('Ancient ruins');
    const textNode = targetSpan.firstChild!;
    const range = document.createRange();
    range.setStart(textNode, 0);
    range.setEnd(textNode, textNode.textContent!.length);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    const spanRect = targetSpan.getBoundingClientRect();
    act(() => {
      targetSpan.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: spanRect.left + 4, clientY: spanRect.top + 4 }));
    });
    act(() => {
      document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, clientX: spanRect.right - 4, clientY: spanRect.top + 4 }));
    });
    await settle(250);

    const yellowBtn = sheet().querySelector<HTMLButtonElement>('.asi-reader-popover__color[data-color="yellow"]');
    expect(yellowBtn).not.toBeNull();
    act(() => yellowBtn!.click());
    await settle(250);

    const markPath = sheet().querySelector<SVGPathElement>('.asi-reader-mark');
    expect(markPath).not.toBeNull();
    const markRect = markPath!.getBoundingClientRect();
    // Highlight shape adds symmetric rounded end-cap padding around the glyphs, so it encloses the span with exact center alignment
    expect(markRect.left).toBeLessThanOrEqual(spanRect.left + 1);
    expect(markRect.right).toBeGreaterThanOrEqual(spanRect.right - 1);
    expect(Math.abs((markRect.left + markRect.right) / 2 - (spanRect.left + spanRect.right) / 2)).toBeLessThan(2);
    expect(Math.abs((markRect.top + markRect.bottom) / 2 - (spanRect.top + spanRect.bottom) / 2)).toBeLessThan(2);

    // Clicking the highlight on the cropped page must hit-test accurately and open HighlightPopover
    act(() => {
      sheet().dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, clientX: (markRect.left + markRect.right) / 2, clientY: (markRect.top + markRect.bottom) / 2 }));
    });
    await settle(200);
    expect(sheet().querySelector(`.asi-reader-popover[aria-label="${t('reader.highlight.label')}"]`)).not.toBeNull();
    act(() => book!.escape());
    await settle(150);

    // Switch to Custom mode -> adjust Sides to 20% and Top & bottom to 18%
    act(() => trigger.click());
    await settle(200);
    act(() => radioInPopover(book!.host, t('reader.display.margins.custom')).click());
    await settle(250);
    const sliders = [...book.host.querySelectorAll<HTMLElement>('.asi-page-display__sliders .asi-slider')];
    expect(sliders).toHaveLength(2);
    for (const slider of sliders) {
      // The thumb rides on the track: its centre on the track's centre line.
      const track = slider.querySelector('.asi-slider__track')!.getBoundingClientRect();
      const thumb = slider.querySelector('.asi-slider__thumb')!.getBoundingClientRect();
      expect(Math.abs((thumb.top + thumb.bottom) / 2 - (track.top + track.bottom) / 2)).toBeLessThan(0.5);
    }
    const thumbs = sliders.map((slider) => slider.querySelector<HTMLElement>('[role=slider]')!);
    slideTo(thumbs[0]!, 20);
    slideTo(thumbs[1]!, 18);
    await settle(500);
    expect(thumbs.map((thumb) => thumb.getAttribute('aria-valuetext'))).toEqual(['20%', '18%']);

    expect(book.job.reader.store.getState().crop).toEqual({ mode: 'custom', x: 0.2, y: 0.18 });
    const customSpanBox = findSpan('Ancient ruins').getBoundingClientRect();
    expect(customSpanBox.width).toBeGreaterThan(autoSpanBox.width);

    // Handout rendered while cropped must still render untouched PDF pixels (full coordinates work)
    const handed: ArrayBuffer[] = [];
    const ok = await showArea(
      book.job.document,
      { showImage: async (bytes) => { handed.push(bytes); return true; }, handout: { shown: () => false, subscribe: () => () => undefined, takeBack: () => undefined } },
      { page: 1, rect: [0, 0, 100, 100] },
      'Cropped handout',
    );
    expect(ok).toBe(true);
    expect(handed.length).toBe(1);

    // Switch back to Full restores original scale and clears record.crop
    act(() => radioInPopover(book!.host, t('reader.display.margins.off')).click());
    await settle(400);
    expect(book.job.reader.store.getState().crop).toBeUndefined();
    expect(sheet().hasAttribute('data-cropped')).toBe(false);
    const restoredSpanBox = findSpan('Ancient ruins').getBoundingClientRect();
    expect(Math.abs(restoredSpanBox.width - beforeSpanBox.width)).toBeLessThan(2);
  });

  it('keeps Dark and Sepia turning-leaf faces and cropped turns continuous with zero bright-white flash', async () => {
    if (!marginPdf) throw new Error('no margin PDF');
    book = await openToolBook({ mode: 'floating', width: 1100, height: 760, page: 1, layout: 'spread', pdf: { ...marginPdf, workers: inPageWorkers() } });
    await settle(700);

    // Enable Dark mode + Custom crop and wait for adjacent pages to preload
    act(() => {
      book!.job.reader.edit({ type: 'tone', tone: 'dark' });
      book!.job.reader.edit({ type: 'crop', crop: { mode: 'custom', x: 0.15, y: 0.14 } });
    });
    await settle(800);

    const rightBefore = book.host.querySelector<HTMLElement>('.asi-book-slot[data-side="right"] > .asi-reader-page')!;
    const croppedWidth = rightBefore.getBoundingClientRect().width;

    // Trigger a spread page turn forward (pages 1-2 -> 3-4) in Dark + cropped mode
    act(() => void book!.keys.step(1, new KeyboardEvent('keydown', { key: 'ArrowRight' })));
    expect(book.host.querySelector('.asi-page-turn__strip')).not.toBeNull();

    // Every turning-leaf picture canvas (under page, front face strips, back face strips) must be dark charcoal, never bright white
    const darkCanvases = [...book.host.querySelectorAll<HTMLCanvasElement>('.asi-page-turn canvas.asi-page-turn__picture')];
    expect(darkCanvases.length).toBeGreaterThan(2);
    for (const canvas of darkCanvases) {
      const stats = canvasPaperStats(canvas);
      expect(lum(stats.median), `white flash on Dark turning leaf paper: ${JSON.stringify(stats)}`).toBeLessThan(55);
      expect(stats.maxLum, `bright white pixel on Dark turning leaf: ${JSON.stringify(stats)}`).toBeLessThan(238);
    }

    // Verify turning leaf width matches cropped slot width (no jump or uncropped strip)
    await holdAt(0);
    const underPage = book.host.querySelector<HTMLElement>('.asi-page-turn__page');
    expect(underPage).not.toBeNull();
    expect(Math.abs(underPage!.getBoundingClientRect().width - croppedWidth)).toBeLessThan(2);

    // Verify screen pixels mid-turn (front and back faces) show dark paper with no bright-white flash
    for (const at of [0.15, 0.78]) {
      await holdAt(at);
      const leafBox = book.host.querySelector('.asi-page-turn__page')!.getBoundingClientRect();
      const px = await screenPixels();
      const sample = px(Math.round(leafBox.left + leafBox.width * 0.5), Math.round(leafBox.top + leafBox.height * 0.65));
      expect(lum(sample), `bright screen pixel during Dark turn at ${at}: ${JSON.stringify(sample)}`).toBeLessThan(70);
    }

    for (const animation of document.getAnimations()) animation.finish();
    await frame();
    await frame();

    // Switch to Sepia mode and turn backward (pages 3-4 -> 1-2) -> turning-leaf canvases must be warm parchment, not white
    act(() => book!.job.reader.edit({ type: 'tone', tone: 'sepia' }));
    await settle(600);
    act(() => void book!.keys.step(-1, new KeyboardEvent('keydown', { key: 'ArrowLeft' })));
    expect(book.host.querySelector('.asi-page-turn__strip')).not.toBeNull();

    const sepiaCanvases = [...book.host.querySelectorAll<HTMLCanvasElement>('.asi-page-turn canvas.asi-page-turn__picture')];
    expect(sepiaCanvases.length).toBeGreaterThan(2);
    for (const canvas of sepiaCanvases) {
      const stats = canvasPaperStats(canvas);
      expect(stats.median[0], `non-sepia paper on Sepia leaf: ${JSON.stringify(stats)}`).toBeGreaterThan(stats.median[1]);
      expect(stats.median[1], `non-sepia paper on Sepia leaf: ${JSON.stringify(stats)}`).toBeGreaterThan(stats.median[2]);
      expect(stats.median[2], `white flash on Sepia leaf: ${JSON.stringify(stats)}`).toBeLessThan(225);
    }

    for (const animation of document.getAnimations()) animation.finish();
    await frame();
  });
});
