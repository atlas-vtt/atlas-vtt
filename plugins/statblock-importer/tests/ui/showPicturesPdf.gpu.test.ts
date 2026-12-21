import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { act } from 'react';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { loadMupdf, provideWasmModule } from '../../src/source/mupdfLoader';
import { box } from '../support/bookOnlyPanel';
import { inPageWorkers } from '../support/inPageWorkers';
import { compiledMupdf } from '../support/mupdfWasm';
import { sha256Of } from '../support/searchBook';
import { openToolBook, type ToolBook } from '../support/toolBook';

/**
 * A press on a picture of a real PDF's page, through the plugin's own worker and MuPDF: the page's images are told
 * without one decoded, the picture is the one marked (not the page's paper nor its ornament), and the press hands Atlas
 * that picture alone, drawn from the PDF four pixels a point; a quarter-page picture is 1,224 by 1,584 pixels, and a
 * panel and its text laid over the picture stay out of it.
 */

/** The picture on the second page, in page points from its top left: a quarter of the page. */
const PICTURE = [60, 300, 366, 696] as const;
/** A dark panel with text laid over the picture's upper left, in page points from the page's top left. */
const PANEL = [70, 310, 190, 360] as const;

let book: ToolBook | null = null;
let pdf: { bytes: ArrayBuffer; sha256: string } | null = null;

async function png(width: number, height: number, colour: string): Promise<Uint8Array> {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('no canvas');
  context.fillStyle = colour;
  context.fillRect(0, 0, width, height);
  context.fillStyle = '#ffffff';
  context.fillRect(width / 4, height / 4, width / 2, height / 2);
  return new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
}

/** Four pages of text; the second also draws its paper, a picture and an ornament. */
async function picturePdf(): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.TimesRoman);
  const [paper, picture, ornament] = await Promise.all([doc.embedPng(await png(64, 82, '#efe6d2')), doc.embedPng(await png(306, 396, '#5a7f9e')), doc.embedPng(await png(20, 20, '#7a3b2b'))]);
  for (let at = 0; at < 4; at++) {
    const sheet = doc.addPage([612, 792]);
    if (at === 1) {
      sheet.drawImage(paper, { x: 0, y: 0, width: 612, height: 792 });
      sheet.drawImage(picture, { x: PICTURE[0], y: 792 - PICTURE[3], width: PICTURE[2] - PICTURE[0], height: PICTURE[3] - PICTURE[1] });
      sheet.drawImage(ornament, { x: 296, y: 740, width: 20, height: 20 });
      sheet.drawRectangle({ x: PANEL[0], y: 792 - PANEL[3], width: PANEL[2] - PANEL[0], height: PANEL[3] - PANEL[1], color: rgb(0.1, 0.1, 0.1) });
      sheet.drawText('Over the picture', { x: PANEL[0] + 6, y: 792 - PANEL[3] + 18, size: 14, font, color: rgb(1, 1, 1) });
    }
    sheet.drawText(`Page ${at + 1} of an invented book`, { x: 60, y: 740, size: 12, font, color: rgb(0.1, 0.1, 0.1) });
  }
  return (await doc.save({ useObjectStreams: false })).slice().buffer;
}

beforeAll(async () => {
  await page.viewport(1280, 900);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
  Object.defineProperty(Element.prototype, 'setPointerCapture', { configurable: true, value: () => undefined });
  const compiled = await compiledMupdf();
  provideWasmModule(() => Promise.resolve(compiled));
  await Promise.all([import('mupdf'), loadMupdf()]);
  const bytes = await picturePdf();
  pdf = { bytes, sha256: await sha256Of(bytes) };
}, 120_000);

afterEach(async () => {
  await book?.unmount();
  book = null;
});

const settle = (ms = 300): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));

describe('a press on a picture of a real PDF', () => {
  it('shows the picture alone, sharp, once, soon after the press', async () => {
    if (!pdf) throw new Error('no PDF');
    book = await openToolBook({ mode: 'floating', width: 1100, height: 820, page: 1, layout: 'single', pdf: { ...pdf, workers: inPageWorkers() } });
    await settle(800);
    act(() => book?.host.querySelector<HTMLButtonElement>(`.asi-reader-tools [aria-label="${t('reader.tool.show')}"]`)?.click());
    const sheet = book.host.querySelector('.asi-reader-page[data-reader-page="1"]');
    const layer = book.host.querySelector('.asi-show-layer');
    if (!sheet || !layer) throw new Error('no page');
    const [left, top, right, bottom] = box(sheet);
    const at = (x: number, y: number): [number, number] => [left + (x / 612) * (right - left), top + (y / 792) * (bottom - top)];
    const pointer = (type: string, [x, y]: [number, number]): void => act(() => void layer.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, clientX: x, clientY: y })));
    // The page's images are told once the tool is on.
    let marked = false;
    for (let tries = 0; tries < 50 && !marked; tries++) {
      await settle(100);
      pointer('pointermove', at(200, 500));
      marked = book.host.querySelector('.asi-show-picture') !== null;
    }
    pointer('pointermove', at(306, 750));
    const ornament = book.host.querySelector('.asi-show-picture');
    pointer('pointermove', at(200, 500));
    pointer('pointerdown', at(200, 500));
    const pressed = performance.now();
    pointer('pointerup', at(200, 500));
    await act(async () => {
      for (let tries = 0; tries < 200 && book?.shown.length === 0; tries++) await new Promise((done) => setTimeout(done, 10));
    });
    const took = performance.now() - pressed;
    const shown = book.shown[0];
    const picture = shown ? await createImageBitmap(new Blob([shown.image])) : null;
    expect([marked, ornament, book.shown.length, book.regions.length, picture?.width, picture?.height, took < 1500]).toEqual([true, null, 1, 0, 1224, 1584, true]);
    // Where the panel and its text lie over the picture, the players see the picture's own blue.
    const canvas = new OffscreenCanvas(picture!.width, picture!.height);
    const context = canvas.getContext('2d')!;
    context.drawImage(picture!, 0, 0);
    const under = (x: number, y: number): number[] => [...context.getImageData((x - PICTURE[0]) * 4, (y - PICTURE[1]) * 4, 1, 1).data];
    for (const [x, y] of [[(PANEL[0] + PANEL[2]) / 2, (PANEL[1] + PANEL[3]) / 2], [PANEL[0] + 10, PANEL[3] - 20]] as const) {
      const [r, g, b, a] = under(x, y);
      expect([Math.abs(r! - 0x5a) < 6, Math.abs(g! - 0x7f) < 6, Math.abs(b! - 0x9e) < 6, a], `${x},${y}`).toEqual([true, true, true, 255]);
    }
  });
});
