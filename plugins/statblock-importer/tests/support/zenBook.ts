import { act } from 'react';
import { userEvent } from 'vitest/browser';
import { t } from '../../src/i18n';
import type { OutlineEntry } from '../../src/source/pdfTypes';
import type { BookSession } from '../../src/book/BookSession';
import type { PageLayout } from '../../src/read/spreads';
import type { Rect } from '../../src/panels/panelGeometry';
import { layerBooks, type LayerBooks } from './layerBooks';

/**
 * A book in Zen mode in the real panel layer and its real shell, put there by its own switch, under a real pointer that
 * moves by its place on the screen: a hidden bar takes no pointer, so a move onto its element would wait for it forever.
 */

export const wait = (ms: number): Promise<void> => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));

/** Longer than the bars take to come or go. */
export const SETTLED_MS = 500;

/** The parts Zen mode shows and hides: the header's top row, its reader's bar and the panel's buttons, and the side panel. */
export const PARTS = { top: '.asi-book-header', bar: '.asi-reader-bar', side: '.asi-reader-side', buttons: '.asi-panel__buttons' } as const;
export type Part = keyof typeof PARTS;

export interface ZenBook {
  readonly books: LayerBooks;
  readonly job: BookSession;
  readonly frame: HTMLElement;
  readonly host: HTMLElement;
  readonly part: (name: Part) => HTMLElement | null;
}

/** Obsidian's largest shadow, which a floating panel and a book in Zen mode cast (`$shadow-elevated`). */
const SHADOW_L = '0px 1.8px 7.3px rgba(0, 0, 0, 0.071), 0px 6.3px 24.7px rgba(0, 0, 0, 0.112), 0px 30px 90px rgba(0, 0, 0, 0.2)';

/** A floating panel at `rect` with the book open at `page` in `layout`, its outline `outline`. */
export async function floatingBook(rect: Rect, { outline = [], page = 0, layout = 'spread' }: { readonly outline?: readonly OutlineEntry[]; readonly page?: number; readonly layout?: PageLayout } = {}): Promise<Omit<ZenBook, 'host'>> {
  const books = await layerBooks(['Book'], { outline });
  document.body.style.setProperty('--shadow-l', SHADOW_L);
  const [book] = books.books;
  if (!book) throw new Error('no book');
  act(() => {
    book.job.reader.edit({ type: 'view', page });
    book.job.reader.edit({ type: 'layout', layout });
  });
  const { frame } = await book.open(rect);
  await wait(600);
  return { books, job: book.job, frame, part: (name) => frame.querySelector<HTMLElement>(PARTS[name]) };
}

/** The book open in a floating panel at `rect`, switched to Zen mode by its button with the real pointer. */
export async function zenBook(rect: Rect, options: Parameters<typeof floatingBook>[1] = {}): Promise<ZenBook> {
  const { books, job, frame } = await floatingBook(rect, options);
  const zen = frame.querySelector<HTMLElement>(`[aria-label="${t('reader.bookOnly.on')}"]`);
  if (!zen) throw new Error('no Zen switch');
  await userEvent.click(zen);
  await wait(1200);
  const host = frame.querySelector<HTMLElement>('.asi-panel__host');
  if (!host) throw new Error('no host');
  return { books, job, frame, host, part: (name) => frame.querySelector<HTMLElement>(PARTS[name]) };
}

/** Moves the pointer to (`x`, `y`) on the screen. */
export const pointAt = (x: number, y: number): Promise<void> => userEvent.hover(document.body, { position: { x: Math.round(x), y: Math.round(y) } });

/** The middle of `element`'s box, `down` of its height from its top. */
export function middleOf(element: Element, down = 0.5): [number, number] {
  const { left, top, width, height } = element.getBoundingClientRect();
  return [left + width / 2, top + height * down];
}

/** Each part of the book's panel: its opacity seen through every element around it, and whether it takes a press at its middle. */
export function seen(zen: ZenBook): Record<string, [number, boolean]> {
  const parts: Record<string, [number, boolean]> = {};
  for (const name of Object.keys(PARTS) as Part[]) {
    const element = zen.part(name);
    if (!element) continue;
    let opacity = 1;
    for (let at: HTMLElement | null = element; at && at !== document.body; at = at.parentElement) opacity *= Number(getComputedStyle(at).opacity);
    const hit = document.elementFromPoint(...middleOf(element));
    parts[name] = [Math.round(opacity * 100) / 100, hit !== null && element.contains(hit)];
  }
  return parts;
}

/** The parts shown, by name, as `seen` finds them: whole and taking presses. */
export const shownParts = (zen: ZenBook): string[] => Object.entries(seen(zen)).filter(([, [opacity, takes]]) => opacity === 1 && takes).map(([name]) => name).sort();

/** The parts hidden, by name, as `seen` finds them: gone and taking no press. */
export const hiddenParts = (zen: ZenBook): string[] => Object.entries(seen(zen)).filter(([, [opacity, takes]]) => opacity === 0 && !takes).map(([name]) => name).sort();
