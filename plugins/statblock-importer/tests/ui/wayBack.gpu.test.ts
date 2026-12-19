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
import { openToolBook, type Theme, type ToolBook } from '../support/toolBook';

/**
 * A real PDF through the plugin's worker, whose pages print their numbers in their feet two behind the file's count
 * and whose fifth page refers to "page 12": once the index's pass has read the feet, the bar reads the printed numbers;
 * the reference is a link, a press on it goes to the page printing 12 and offers the way back (moving nothing of the bar), which returns to the
 * very place, zoomed in as it was; a jump to a height while zoomed in shows that height and keeps the zoom.
 */

const PAGES = 24;
let pdf: { bytes: ArrayBuffer; sha256: string } | null = null;
let book: ToolBook | null = null;

async function numberedPdf(): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.TimesRoman);
  for (let at = 0; at < PAGES; at++) {
    const sheet = doc.addPage([612, 792]);
    sheet.drawRectangle({ x: 0, y: 0, width: 612, height: 792, color: rgb(0.97, 0.95, 0.9) });
    for (let line = 0; line < 30; line++) sheet.drawText(`Line ${line + 1} of the text of this page, as a book sets its prose.`, { x: 60, y: 700 - line * 18, size: 11, font, color: rgb(0.1, 0.1, 0.1) });
    if (at === 4) sheet.drawText('The hag keeps her lair in the fen; for its rooms, see page 12.', { x: 60, y: 718, size: 11, font, color: rgb(0.1, 0.1, 0.1) });
    if (at >= 2) sheet.drawText(String(at - 1), { x: 300, y: 36, size: 10, font });
  }
  return (await doc.save({ useObjectStreams: false })).slice().buffer;
}

beforeAll(async () => {
  await page.viewport(1280, 860);
  document.body.style.cssText = 'margin: 0; background: rgb(47 93 58)';
  const compiled = await compiledMupdf();
  provideWasmModule(() => Promise.resolve(compiled));
  await Promise.all([import('mupdf'), loadMupdf()]);
  const bytes = await numberedPdf();
  pdf = { bytes, sha256: await sha256Of(bytes) };
}, 120_000);

afterEach(async () => {
  await book?.unmount();
  book = null;
});

const settle = (ms = 300): Promise<void> => act(async () => new Promise((done) => setTimeout(done, ms)));
const where = (one: ToolBook): string => one.host.querySelector('.asi-book-bar__where')?.textContent ?? '';

async function opened(theme: Theme = 'dark'): Promise<ToolBook> {
  if (!pdf) throw new Error('no PDF');
  book = await openToolBook({ mode: 'floating', width: 1100, height: 800, page: 4, layout: 'single', theme, pdf: { ...pdf, workers: inPageWorkers() } });
  for (let tries = 0; tries < 100 && where(book) !== t('book.pageLabel', { page: 3 }); tries++) await settle(100);
  return book;
}

function spreadOf(one: ToolBook): HTMLElement {
  const spread = one.host.querySelector<HTMLElement>('.asi-book-spread');
  if (!spread) throw new Error('no spread');
  return spread;
}

describe('the way back after a page reference followed', () => {
  it('reads the printed numbers, follows the reference, and goes back to the very place, zoomed in as it was', async () => {
    const one = await opened();
    const printed = where(one);
    act(() => one.host.querySelector<HTMLButtonElement>(`[aria-label="${t('book.zoomIn')}"]`)?.click());
    await settle(700);
    const spread = spreadOf(one);
    act(() => {
      spread.scrollTop = 40;
    });
    await settle(200);
    const width = box(one.host.querySelector('.asi-reader-page') ?? spread)[2] - box(one.host.querySelector('.asi-reader-page') ?? spread)[0];
    let reference: HTMLButtonElement | null = null;
    for (let tries = 0; tries < 50 && !reference; tries++) {
      await settle(100);
      reference = one.host.querySelector<HTMLButtonElement>('.asi-reader-reference');
    }
    const label = reference?.getAttribute('aria-label');
    const centre = (): number => {
      const [left, , right] = box(one.host.querySelector('.asi-book-bar__where') ?? spread);
      return Math.round((left + right) / 2);
    };
    const steady = centre();
    act(() => reference?.click());
    await settle(600);
    // The way back coming moves nothing of the bar: the page label stays centred where it was.
    const moved = Math.abs(centre() - steady);
    const after = [where(one), Math.round(box(one.host.querySelector('.asi-reader-page') ?? spread)[2] - box(one.host.querySelector('.asi-reader-page') ?? spread)[0])];
    // Read further down the page gone to: Back returns to the place left, not to where this one was read.
    act(() => {
      spread.scrollTop = 300;
    });
    await settle(200);
    const back = one.host.querySelector<HTMLButtonElement>('.asi-reader-bar__back');
    const backLabel = back?.getAttribute('aria-label');
    act(() => back?.click());
    await settle(700);
    expect([printed, label, moved <= 1, after, backLabel, where(one), Math.abs(spread.scrollTop - 40) < 4, one.host.querySelector('.asi-reader-bar__back')]).toEqual([
      t('book.pageLabel', { page: 3 }), t('reader.link.toPage', { page: 12 }), true, [t('book.pageLabel', { page: 12 }), Math.round(width)], t('reader.back', { page: 3 }), t('book.pageLabel', { page: 3 }), true, null,
    ]);
  });

  it('shows the height a highlight in the side list names, zoomed in, and keeps the zoom', async () => {
    const one = await opened();
    act(() => one.job.reader.edit({ type: 'highlight', highlight: { id: 'low', page: 16, rects: [[60, 640, 400, 654]], text: 'Line', color: 'yellow', createdAt: 1 } }));
    act(() => one.host.querySelector<HTMLButtonElement>(`[aria-label="${t('book.zoomIn')}"]`)?.click());
    await settle(700);
    const zoomed = one.host.querySelector('.asi-reader-page')?.getBoundingClientRect().width ?? 0;
    act(() => one.host.querySelector<HTMLButtonElement>(`[aria-label="${t('reader.side.show')}"]`)?.click());
    act(() => [...one.host.querySelectorAll<HTMLElement>('.asi-reader-side [role="radio"]')].find((each) => each.textContent === t('reader.side.highlights'))?.click());
    await settle();
    act(() => one.host.querySelector<HTMLElement>('.asi-reader-side__highlight button.asi-reader-side__row')?.click());
    await settle(900);
    const sheet = one.host.querySelector('.asi-reader-page[data-reader-page="16"]');
    const [, top, , bottom] = sheet ? box(sheet) : [0, 0, 0, 0];
    const mark = top + (647 / 792) * (bottom - top);
    const [, viewTop, , viewBottom] = box(spreadOf(one));
    expect([Math.round(sheet?.getBoundingClientRect().width ?? 0), mark > viewTop && mark < viewBottom]).toEqual([Math.round(zoomed), true]);
  });
});
