import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { act } from 'react';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { loadMupdf, provideWasmModule } from '../../src/source/mupdfLoader';
import { showArea } from '../../src/ui/show/handout';
import { box } from '../support/bookOnlyPanel';
import { inPageWorkers } from '../support/inPageWorkers';
import { compiledMupdf } from '../support/mupdfWasm';
import { sha256Of } from '../support/searchBook';
import { screenPixels, type Rgb } from '../support/screenPixels';
import { openToolBook, type Theme, type ToolBook } from '../support/toolBook';

/**
 * End-to-end browser verification of PDF optional content groups (layers), art-preserving Dark/Sepia page tones,
 * untoned player handouts, and the reader bar appearance popover in dark and light themes.
 */

const PAGE_W = 400;
const PAGE_H = 500;
/** Opaque framed blue artwork box in page points (top-left origin). */
const OPAQUE_ART = [40, 140, 180, 280] as const;
/** Transparent-border crimson vignette box in page points (top-left origin). */
const VIGNETTE_ART = [220, 140, 360, 280] as const;

let book: ToolBook | null = null;
let layeredPdf: { bytes: ArrayBuffer; sha256: string } | null = null;
let artPdf: { bytes: ArrayBuffer; sha256: string } | null = null;

function makeMultiLayerPdf(): ArrayBuffer {
  const objs: string[] = [];
  const add = (body: string): number => {
    objs.push(body);
    return objs.length;
  };
  add('<< /Type /Catalog /Pages 2 0 R /OCProperties << /OCGs [5 0 R 6 0 R 7 0 R] /D << /BaseState /ON /OFF [6 0 R] /Order [5 0 R 6 0 R 7 0 R] >> >> >>');
  add('<< /Type /Pages /Kids [3 0 R 8 0 R] /Count 2 >>');
  add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 500] /Resources << /Properties << /MC0 5 0 R /MC1 6 0 R /MC2 7 0 R >> >> /Contents 4 0 R >>');
  const stream = [
    '/OC /MC0 BDC',
    '0.85 0.12 0.12 rg 40 280 140 160 re f',
    'EMC',
    '/OC /MC1 BDC',
    '0.12 0.25 0.85 rg 220 280 140 160 re f',
    'EMC',
    '/OC /MC2 BDC',
    '0.4 0.4 0.4 rg 160 40 80 40 re f',
    'EMC',
  ].join('\n');
  add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  add('<< /Type /OCG /Name (Background) >>');
  add('<< /Type /OCG /Name (GM Notes) >>');
  add('<< /Type /OCG /Name () >>');
  add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 500] /Resources << >> /Contents 9 0 R >>');
  add('<< /Length 0 >>\nstream\n\nendstream');

  let out = '%PDF-1.5\n';
  const offsets: number[] = [0];
  for (let i = 0; i < objs.length; i++) {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${objs[i]}\nendobj\n`;
  }
  const xrefPos = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i++) out += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return new TextEncoder().encode(out).slice().buffer;
}

async function pngBytes(width: number, height: number, draw: (ctx: OffscreenCanvasRenderingContext2D) => void): Promise<Uint8Array> {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  draw(ctx);
  return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
}

async function makeArtPdf(): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const opaque = await doc.embedPng(await pngBytes(140, 140, (ctx) => {
    ctx.fillStyle = '#1f5fb8';
    ctx.fillRect(0, 0, 140, 140);
    ctx.fillStyle = '#e0a020';
    ctx.fillRect(35, 35, 70, 70);
  }));
  const vignette = await doc.embedPng(await pngBytes(140, 140, (ctx) => {
    ctx.clearRect(0, 0, 140, 140);
    ctx.fillStyle = '#c82828';
    ctx.fillRect(32, 32, 76, 76);
  }));
  for (let i = 0; i < 2; i++) {
    const p = doc.addPage([PAGE_W, PAGE_H]);
    // Dark bold bar simulating heavy text ink near top
    p.drawRectangle({ x: 40, y: PAGE_H - 90, width: 220, height: 26, color: rgb(0.05, 0.05, 0.05) });
    p.drawText('Sample Heading Text', { x: 40, y: PAGE_H - 50, size: 18, font, color: rgb(0.05, 0.05, 0.05) });
    if (i === 0) {
      p.drawImage(opaque, { x: OPAQUE_ART[0], y: PAGE_H - OPAQUE_ART[3], width: OPAQUE_ART[2] - OPAQUE_ART[0], height: OPAQUE_ART[3] - OPAQUE_ART[1] });
      p.drawImage(vignette, { x: VIGNETTE_ART[0], y: PAGE_H - VIGNETTE_ART[3], width: VIGNETTE_ART[2] - VIGNETTE_ART[0], height: VIGNETTE_ART[3] - VIGNETTE_ART[1] });
    }
  }
  return (await doc.save({ useObjectStreams: false })).slice().buffer;
}

const settle = (ms = 350): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));
const lum = ([r, g, b]: Rgb): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

function parseRgb(css: string): Rgb {
  const match = css.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!match) throw new Error(`unexpected color: ${css}`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function contrastRatio([r1, g1, b1]: Rgb, [r2, g2, b2]: Rgb): number {
  const rel = (r: number, g: number, b: number): number => {
    const ch = (c: number): number => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
  };
  const l1 = rel(r1, g1, b1);
  const l2 = rel(r2, g2, b2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function pageCanvasPixel(sheet: Element, pageX: number, pageY: number): Rgb {
  const canvas = sheet.querySelector<HTMLCanvasElement>('canvas.asi-book-page__canvas');
  if (!canvas || canvas.width === 0 || canvas.height === 0) throw new Error('no drawn canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no 2d context');
  const px = Math.min(canvas.width - 1, Math.max(0, Math.round((pageX / PAGE_W) * canvas.width)));
  const py = Math.min(canvas.height - 1, Math.max(0, Math.round((pageY / PAGE_H) * canvas.height)));
  const [r = 0, g = 0, b = 0] = ctx.getImageData(px, py, 1, 1).data;
  return [r, g, b];
}

beforeAll(async () => {
  await page.viewport(1280, 900);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
  const compiled = await compiledMupdf();
  provideWasmModule(() => Promise.resolve(compiled));
  await Promise.all([import('mupdf'), loadMupdf()]);
  const lBytes = makeMultiLayerPdf();
  layeredPdf = { bytes: lBytes, sha256: await sha256Of(lBytes) };
  const aBytes = await makeArtPdf();
  artPdf = { bytes: aBytes, sha256: await sha256Of(aBytes) };
}, 120_000);

afterEach(async () => {
  await book?.unmount();
  book = null;
});

describe('PDF layers and reading tones', () => {
  it('toggles real PDF OCG layers, updates rendered pixels without flashing, persists overrides, and resets to defaults', async () => {
    if (!layeredPdf) throw new Error('no layered PDF');
    book = await openToolBook({ mode: 'floating', width: 960, height: 720, page: 0, layout: 'single', pdf: { ...layeredPdf, workers: inPageWorkers() } });
    await settle(600);
    const sheet = book.host.querySelector('.asi-reader-page[data-reader-page="0"]');
    if (!sheet) throw new Error('no page 0');

    // Initial render: Background (left, red) ON, GM Notes (right, blue) OFF
    const beforeLeft = pageCanvasPixel(sheet, 110, 140);
    const beforeRight = pageCanvasPixel(sheet, 290, 140);
    expect(beforeLeft[0]).toBeGreaterThan(180);
    expect(beforeLeft[1]).toBeLessThan(60);
    expect(lum(beforeRight)).toBeGreaterThan(240);

    // Open appearance popover
    const trigger = book.host.querySelector<HTMLButtonElement>(`.asi-reader-bar [aria-label="${t('reader.display.label')}"]`);
    if (!trigger) throw new Error('no display button');
    act(() => trigger.click());
    await settle(300);

    const rows = [...book.host.querySelectorAll('.asi-page-display__layers .asi-page-display__switch')];
    expect(rows).toHaveLength(2);
    expect(book.host.querySelector('.asi-page-display__reset')).toBeNull();

    const switchFor = (name: string): HTMLElement => {
      const row = rows.find((each) => each.querySelector('.asi-page-display__switch-name')?.textContent === name);
      const sw = row?.querySelector<HTMLElement>('[role="switch"]');
      if (!sw) throw new Error(`no switch for ${name}`);
      return sw;
    };

    expect(switchFor('Background').getAttribute('aria-checked')).toBe('true');
    expect(switchFor('GM Notes').getAttribute('aria-checked')).toBe('false');

    // Toggle Background OFF and GM Notes ON
    act(() => switchFor('Background').click());
    await settle(400);
    act(() => switchFor('GM Notes').click());
    await settle(500);

    expect(sheet.querySelector('canvas[data-drawn]')).not.toBeNull();
    const afterLeft = pageCanvasPixel(sheet, 110, 140);
    const afterRight = pageCanvasPixel(sheet, 290, 140);
    expect(lum(afterLeft)).toBeGreaterThan(240);
    expect(afterRight[2]).toBeGreaterThan(180);
    expect(afterRight[0]).toBeLessThan(60);
    expect(book.job.reader.store.getState().layers).toEqual({ Background: false, 'GM Notes': true });

    // Reset button restores PDF defaults and clears persisted overrides
    const resetBtn = book.host.querySelector<HTMLButtonElement>('.asi-page-display__reset');
    expect(resetBtn).not.toBeNull();
    act(() => resetBtn!.click());
    await settle(500);

    expect(book.host.querySelector('.asi-page-display__reset')).toBeNull();
    expect(book.job.reader.store.getState().layers).toBeUndefined();
    const restoredLeft = pageCanvasPixel(sheet, 110, 140);
    const restoredRight = pageCanvasPixel(sheet, 290, 140);
    expect(restoredLeft[0]).toBeGreaterThan(180);
    expect(lum(restoredRight)).toBeGreaterThan(240);
  });

  it('switches Original / Sepia / Dark without ruining coloured art or leaving vignette haloes, while keeping handouts untoned', async () => {
    if (!artPdf) throw new Error('no art PDF');
    book = await openToolBook({ mode: 'floating', width: 960, height: 720, page: 0, layout: 'single', pdf: { ...artPdf, workers: inPageWorkers() } });
    await settle(600);
    const sheet = book.host.querySelector('.asi-reader-page[data-reader-page="0"]');
    if (!sheet) throw new Error('no page 0');

    // Add a highlight on page 0 so we verify it stays visible in dark mode
    act(() => book!.job.reader.edit({ type: 'highlight', highlight: { id: 'h-tone', page: 0, rects: [[40, 340, 200, 370]], text: 'Highlighted', color: 'yellow', createdAt: 1 } }));
    await settle(200);

    const trigger = book.host.querySelector<HTMLButtonElement>(`.asi-reader-bar [aria-label="${t('reader.display.label')}"]`);
    if (!trigger) throw new Error('no display button');
    act(() => trigger.click());
    await settle(200);

    const radio = (label: string): HTMLButtonElement => {
      const btn = [...book!.host.querySelectorAll<HTMLButtonElement>('.asi-page-display__popover [role="radio"]')].find((each) => each.textContent === label);
      if (!btn) throw new Error(`no radio ${label}`);
      return btn;
    };

    // Sepia tone: warm parchment (R > G > B), crisp dark ink
    act(() => radio(t('reader.display.tone.sepia')).click());
    await settle(300);
    expect(book.job.reader.store.getState().tone).toBe('sepia');
    const sepiaPaper = pageCanvasPixel(sheet, 12, 12);
    const sepiaInk = pageCanvasPixel(sheet, 120, 77);
    expect(sepiaPaper[0]).toBeGreaterThan(sepiaPaper[1]);
    expect(sepiaPaper[1]).toBeGreaterThan(sepiaPaper[2]);
    expect(contrastRatio(sepiaPaper, sepiaInk)).toBeGreaterThan(10);

    // Dark tone: dark charcoal paper, high-contrast light ink, preserved coloured artwork, NO bright vignette halo
    act(() => radio(t('reader.display.tone.dark')).click());
    await settle(600);
    expect(book.job.reader.store.getState().tone).toBe('dark');
    const darkPaper = pageCanvasPixel(sheet, 12, 12);
    const darkInk = pageCanvasPixel(sheet, 120, 77);
    const darkOpaqueBlue = pageCanvasPixel(sheet, 55, 155);
    const darkOpaqueGold = pageCanvasPixel(sheet, 110, 210);
    const darkVignetteMargin = pageCanvasPixel(sheet, 230, 150);
    const darkVignetteRed = pageCanvasPixel(sheet, 290, 210);

    expect(lum(darkPaper)).toBeLessThan(45);
    expect(lum(darkInk)).toBeGreaterThan(180);
    expect(contrastRatio(darkPaper, darkInk)).toBeGreaterThan(10);
    // Opaque art keeps blue border & gold center (NOT photo-inverted!)
    expect(darkOpaqueBlue[2]).toBeGreaterThan(darkOpaqueBlue[0] + 80);
    expect(darkOpaqueGold[0]).toBeGreaterThan(darkOpaqueGold[2] + 100);
    // Transparent vignette's white margin becomes dark charcoal (NO bright halo!) while red interior stays red
    expect(lum(darkVignetteMargin)).toBeLessThan(45);
    expect(darkVignetteRed[0]).toBeGreaterThan(darkVignetteRed[1] + 90);
    expect(darkVignetteRed[0]).toBeGreaterThan(darkVignetteRed[2] + 90);

    // Close popover to inspect highlight screen pixels on the dark page
    act(() => book!.escape());
    await settle(250);
    const [left, top, right, bottom] = box(sheet);
    const screen = await screenPixels();
    const hlRgb = screen(left + (120 / PAGE_W) * (right - left), top + (355 / PAGE_H) * (bottom - top));
    const pageRgb = screen(left + (12 / PAGE_W) * (right - left), top + (12 / PAGE_H) * (bottom - top));
    expect(lum(hlRgb) - lum(pageRgb)).toBeGreaterThan(30);

    // Handout rendered in Dark mode must still be original untoned white paper
    const handed: ArrayBuffer[] = [];
    const ok = await showArea(
      book.job.document,
      { showImage: async (bytes) => { handed.push(bytes); return true; }, handout: { shown: () => false, subscribe: () => () => undefined, takeBack: () => undefined } },
      { page: 0, rect: [0, 0, 100, 100] },
      'Untoned handout',
    );
    expect(ok).toBe(true);
    const handoutBmp = await createImageBitmap(new Blob([handed[0]!]));
    const hc = new OffscreenCanvas(handoutBmp.width, handoutBmp.height);
    const hctx = hc.getContext('2d')!;
    hctx.drawImage(handoutBmp, 0, 0);
    const [hr = 0, hg = 0, hb = 0] = hctx.getImageData(4, 4, 1, 1).data;
    expect(lum([hr, hg, hb])).toBeGreaterThan(240);
    handoutBmp.close();

    // Switch back to Original restores white paper and clears record.tone
    act(() => trigger.click());
    await settle(200);
    act(() => radio(t('reader.display.tone.paper')).click());
    await settle(300);
    expect(book.job.reader.store.getState().tone).toBeUndefined();
    expect(lum(pageCanvasPixel(sheet, 12, 12))).toBeGreaterThan(240);
  });

  for (const theme of ['dark', 'light'] as const satisfies readonly Theme[]) {
    it(`keeps popover inside narrow panel, omits layers when absent, uses neutral chosen state with AA contrast, and closes on Escape/outside click (${theme})`, async () => {
      book = await openToolBook({ mode: 'floating', width: 480, height: 640, layout: 'single', theme, page: 3 });
      await settle(400);

      const trigger = book.host.querySelector<HTMLButtonElement>(`.asi-reader-bar [aria-label="${t('reader.display.label')}"]`);
      if (!trigger) throw new Error('no display button');
      act(() => trigger.click());
      await settle(250);

      const popover = book.host.querySelector<HTMLElement>('.asi-page-display__popover');
      expect(popover).not.toBeNull();
      // No layers in this book -> layers section cleanly omitted
      expect(book.host.querySelector('.asi-page-display__section--layers')).toBeNull();

      // Fits inside the 480px panel bounds
      const popBox = box(popover!);
      const panelBox = box(book.frame);
      expect(popBox[0]).toBeGreaterThanOrEqual(panelBox[0]);
      expect(popBox[2]).toBeLessThanOrEqual(panelBox[2]);
      expect(popBox[3]).toBeLessThanOrEqual(panelBox[3]);

      // Chosen segment is neutral (not accent) and meets WCAG AA contrast (>= 4.5:1)
      const active = popover!.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')!;
      const heading = popover!.querySelector<HTMLElement>('.asi-page-display__heading')!;
      const popBg = parseRgb(getComputedStyle(popover!).backgroundColor);
      const activeBg = parseRgb(getComputedStyle(active).backgroundColor);
      const activeFg = parseRgb(getComputedStyle(active).color);
      const headingFg = parseRgb(getComputedStyle(heading).color);
      // Neutral chosen background (not purple accent #7a6ae6)
      expect(Math.max(...activeBg) - Math.min(...activeBg)).toBeLessThan(15);
      expect(contrastRatio(activeBg, activeFg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(popBg, headingFg)).toBeGreaterThanOrEqual(4.5);

      // Escape closes and returns focus to trigger
      expect(book.escape()).toBe(true);
      await settle(150);
      expect(book.host.querySelector('.asi-page-display__popover')).toBeNull();

      // Reopen and verify click outside closes
      act(() => trigger.click());
      await settle(150);
      expect(book.host.querySelector('.asi-page-display__popover')).not.toBeNull();
      act(() => {
        book!.host.querySelector('.asi-reader__spread')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      });
      await settle(150);
      expect(book.host.querySelector('.asi-page-display__popover')).toBeNull();
    });
  }
});
