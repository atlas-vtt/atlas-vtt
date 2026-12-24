import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { act } from 'react';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import '../../styles/importer.scss';
import { t } from '../../src/i18n';
import { loadMupdf, provideWasmModule } from '../../src/source/mupdfLoader';
import { inPageWorkers } from '../support/inPageWorkers';
import { compiledMupdf } from '../support/mupdfWasm';
import { sha256Of } from '../support/searchBook';
import { openToolBook, type ToolBook } from '../support/toolBook';

/**
 * Text copied from a real PDF's page in the reader, through the plugin's worker: Ctrl/Cmd+C gives a paragraph, its
 * lines joined, its broken word whole, the next paragraph a blank line apart; a highlight made of the same selection
 * stores the same text.
 */

const LINES = [
  'The hag keeps her lair where the fen meets the old road, and',
  'she trades in secrets with any who dare to ask her; the price',
  'is a memory, never gold, and the memory she takes is the warm-',
  'est one you hold.',
  '',
  'Her hut stands on stilts above the black water, lit at dusk.',
];
const COPIED = 'The hag keeps her lair where the fen meets the old road, and she trades in secrets with any who dare to ask her; the price is a memory, never gold, and the memory she takes is the warmest one you hold.\n\nHer hut stands on stilts above the black water, lit at dusk.';

let pdf: { bytes: ArrayBuffer; sha256: string } | null = null;
let book: ToolBook | null = null;

beforeAll(async () => {
  await page.viewport(1280, 860);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
  const compiled = await compiledMupdf();
  provideWasmModule(() => Promise.resolve(compiled));
  await Promise.all([import('mupdf'), loadMupdf()]);
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.TimesRoman);
  for (let at = 0; at < 3; at++) {
    const sheet = doc.addPage([612, 792]);
    sheet.drawRectangle({ x: 0, y: 0, width: 612, height: 792, color: rgb(0.97, 0.95, 0.9) });
    LINES.forEach((text, line) => text && sheet.drawText(text, { x: 60, y: 700 - line * 14, size: 11, font, color: rgb(0.1, 0.1, 0.1) }));
    for (let line = 0; line < 20; line++) sheet.drawText('A line of the page’s other text, set shorter.', { x: 60, y: 560 - line * 14, size: 11, font });
  }
  const bytes = (await doc.save({ useObjectStreams: false })).slice().buffer;
  pdf = { bytes, sha256: await sha256Of(bytes) };
}, 120_000);

afterEach(async () => {
  await book?.unmount();
  book = null;
});

const settle = (ms = 300): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));

/** The page's text layer, shown once the pointer rests on the page. */
async function textLayer(one: ToolBook): Promise<Element> {
  const sheet = one.host.querySelector('.asi-reader-page[data-reader-page="1"]');
  if (!sheet) throw new Error('no page');
  await userEvent.hover(sheet);
  for (let tries = 0; tries < 50 && !sheet.querySelector('.asi-reader-text__span'); tries++) await settle(100);
  const layer = sheet.querySelector('.asi-reader-text');
  if (!layer) throw new Error('no text');
  return layer;
}

/** Selects the text layer's spans from the first to the one holding `last`. */
function select(layer: Element, last: string): void {
  const spans = [...layer.querySelectorAll('.asi-reader-text__span')];
  const first = spans[0]?.firstChild;
  const end = spans.find((span) => span.textContent?.includes(last))?.firstChild;
  if (!first || !end) throw new Error('no spans');
  const range = document.createRange();
  range.setStart(first, 0);
  range.setEnd(end, end.textContent?.length ?? 0);
  document.getSelection()?.removeAllRanges();
  document.getSelection()?.addRange(range);
}

describe('text copied from a book', () => {
  it('is a paragraph by Ctrl/Cmd+C, and the text a highlight of it stores', async () => {
    if (!pdf) throw new Error('no PDF');
    book = await openToolBook({ mode: 'floating', width: 1100, height: 800, page: 1, layout: 'single', pdf: { ...pdf, workers: inPageWorkers() } });
    await settle(800);
    const layer = await textLayer(book);
    select(layer, 'lit at dusk');
    const event = new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: new DataTransfer() });
    act(() => void layer.querySelector('.asi-reader-text__span')?.dispatchEvent(event));
    const copied = event.clipboardData?.getData('text/plain');
    act(() => void layer.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, clientX: 10, clientY: 10 })));
    await settle();
    act(() => book?.host.querySelector<HTMLButtonElement>(`.asi-reader-popover [aria-label="${t('reader.color.yellow')}"]`)?.click());
    await settle();
    expect([event.defaultPrevented, copied, book.job.reader.store.getState().highlights[0]?.text]).toEqual([true, COPIED, COPIED]);
  });
});
