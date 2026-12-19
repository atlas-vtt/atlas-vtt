import { act } from 'react';
import { cdp, userEvent } from 'vitest/browser';
import type { PdfWorkers } from '../../src/book/pdfDocument';
import { t } from '../../src/i18n';
import { loadMupdf, provideWasmModule } from '../../src/source/mupdfLoader';
import { inPageWorkers } from './inPageWorkers';
import { OBSIDIAN } from './kitStage';
import { compiledMupdf } from './mupdfWasm';
import { screenStage, type ScreenStage } from './screenStage';
import { searchPdf, sha256Of } from './searchBook';
import { openToolBook, type Theme, type ToolBook, type ToolBookPlace } from './toolBook';

/**
 * The book's search in a real panel, for browser tests: the invented book of `searchBook` read by the plugin's own
 * PDF worker, under Obsidian's default themes as far as the search reads them, its menu's colours included.
 */

/** Obsidian's default colours and type, without the ground it gives a whole page, and its menu's surface. */
export function themeOf(theme: Theme): string {
  const menu = '--menu-background: var(--background-secondary); --menu-border-color: var(--background-modifier-border-hover); --scrollbar-thumb-bg: color-mix(in oklch, var(--mono-100) 20%, transparent);';
  return `${OBSIDIAN[theme].replace(/ background: #[0-9a-f]+;$/, '')} ${menu}`;
}

export interface SearchPdf {
  readonly bytes: ArrayBuffer;
  readonly sha256: string;
}

/** MuPDF made ready as the plugin has it ready, and the book: once for a file's tests. */
export async function readySearchPdf(options: Parameters<typeof searchPdf>[0] = {}): Promise<SearchPdf> {
  const compiled = await compiledMupdf();
  provideWasmModule(() => Promise.resolve(compiled));
  await Promise.all([import('mupdf'), loadMupdf()]);
  const bytes = await searchPdf(options);
  return { bytes, sha256: await sha256Of(bytes) };
}

/**
 * Time passing as it does in Obsidian: not inside React's `act`, which holds every update back until its scope ends,
 * so a list would come only when the wait is over.
 */
export const settle = (ms = 400): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** Runs `run` with React told it is in no test's `act`, so updates made by timers and keys are drawn as they come, unreported. */
export async function unacted<T>(run: () => Promise<T>): Promise<T> {
  const before: unknown = Reflect.get(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', false);
  try {
    return await run();
  } finally {
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', before);
  }
}

/** The book in its panel, its text read for the search unless `workers` hold that back. */
export async function openSearchBook(pdf: SearchPdf, place: ToolBookPlace, workers: PdfWorkers = inPageWorkers(), read = true): Promise<ToolBook> {
  const theme = place.theme ?? 'dark';
  const opened = await openToolBook({ ...place, theme, pdf: { ...pdf, workers } });
  const layer = opened.frame.closest<HTMLElement>('.asi-panel-layer');
  if (layer) layer.style.cssText += themeOf(theme);
  for (let tries = 0; read && tries < 600 && !['ready', 'scanned', 'restricted'].includes(opened.job.searchIndex.getProgress().phase); tries++) await settle(50);
  await settle(200);
  return opened;
}

/** The book in a box of Atlas's DM screen, `width` by `height`. */
export async function openScreenBook(pdf: SearchPdf, width: number, height: number, theme: Theme): Promise<{ readonly stage: ScreenStage; readonly host: HTMLElement }> {
  const stage = await screenStage(pdf.bytes);
  const { pane, host } = stage.pane(width, height, theme);
  pane.style.cssText += themeOf(theme);
  pane.classList.add('asi-importer');
  act(() => void stage.screens.show(stage.sha256, host));
  for (let tries = 0; tries < 400 && !host.querySelector('.asi-reader-page'); tries++) await settle(25);
  for (let tries = 0; tries < 600 && stage.job()?.searchIndex.getProgress().phase !== 'ready'; tries++) await settle(50);
  await settle(300);
  return { stage, host };
}

/** Asks the browser for reduced motion, or no longer (`false`), as the system's setting would. */
export async function reduceMotion(reduce: boolean): Promise<void> {
  // The session's type names no commands where the provider's own types are not loaded.
  const session = cdp() as unknown as { readonly send: (method: string, params: unknown) => Promise<unknown> };
  await session.send('Emulation.setEmulatedMedia', { features: reduce ? [{ name: 'prefers-reduced-motion', value: 'reduce' }] : [] });
}

/** Opens the search with its button and types `query` with real keys; the list has come once this returns. */
export async function typeSearch(host: HTMLElement, query: string, wait = 600): Promise<void> {
  const button = host.querySelector<HTMLElement>(`[aria-label="${t('book.find.label', { key: 'Ctrl+F' })}"]`);
  if (button) await userEvent.click(button);
  else await userEvent.click(host.querySelector('.asi-book-find input') ?? host);
  await settle(100);
  await userEvent.keyboard('{Control>}a{/Control}{Backspace}');
  if (query) await userEvent.keyboard(query);
  await settle(wait);
}
