import { vi } from 'vitest';
import { LibrarySearches } from '../../src/plugin/LibrarySearches';
import { offsetNumbers } from '../../src/read/pageNumbers';
import type { Shelf } from '../../src/shelf/Shelf';
import type { LibraryFindParts } from '../../src/ui/shelf/LibraryFindIn';
import { OBSIDIAN } from './kitStage';
import { settle } from './searchStage';
import type { Theme } from './toolBook';

/**
 * Atlas's content as it stands on the Books tab, for the browser tests of the search of the books' text: under its
 * location row a box that scrolls, padded and spaced as Atlas's content is (`.atlas-asset-manager-content`: 16 px and
 * 16 px between sections), its books whose names hold the search in a section over the box it hands in, or none.
 */

/** Atlas's content: its padding, and the room between its sections. */
export const CONTENT_PADDING = 16;
export const SECTION_GAP = 16;
/** Every page of the invented books prints its number ten past its count in the file. */
export const PRINTED = 10;

export interface AtlasBox {
  readonly location: HTMLElement;
  readonly scroller: HTMLElement;
  readonly host: HTMLElement;
  readonly closed: ReturnType<typeof vi.fn>;
  readonly search: (query: string) => void;
  /** Types `query` a key at a time, as Atlas hands on each key. */
  readonly type: (query: string, keyMs?: number) => Promise<void>;
}

/** A cover drawn here, so it loads as a cover file does without the network. */
function coverPicture(hue: number): string {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [120, 168];
  const context = canvas.getContext('2d');
  if (!context) return '';
  const gradient = context.createLinearGradient(0, 0, 0, canvas.height);
  gradient.addColorStop(0, `hsl(${hue} 55% 55%)`);
  gradient.addColorStop(1, `hsl(${hue + 40} 50% 22%)`);
  context.fillStyle = gradient;
  context.fillRect(0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}

export interface BoxOptions {
  readonly theme: Theme;
  /** The books Atlas lists in the collection shown. */
  readonly books: readonly string[];
  /** Atlas shows books whose names hold the search over the box. */
  readonly titles?: boolean;
  readonly width?: number;
  readonly covers?: boolean;
}

export function atlasBox(shelf: Shelf, { theme, books, titles = true, width = 1200, covers = true }: BoxOptions, cleanup: (() => void)[]): AtlasBox {
  const ground = document.body.appendChild(document.createElement('div'));
  ground.className = `theme-${theme}`;
  ground.style.cssText = `${OBSIDIAN[theme]} position: absolute; inset: 0; padding: 16px 24px;`;
  const location = ground.createDiv({ text: 'Location' });
  location.style.cssText = `width: ${width}px; height: 32px; padding: 0 ${CONTENT_PADDING}px; box-sizing: border-box; color: var(--text-faint); font: 12px/32px sans-serif;`;
  const scroller = ground.createDiv();
  scroller.style.cssText = `position: relative; display: flex; flex-direction: column; gap: ${SECTION_GAP}px; width: ${width}px; height: 700px; overflow-y: auto; padding: ${CONTENT_PADDING}px; box-sizing: border-box;`;
  if (titles) {
    const section = scroller.createDiv({ cls: 'titles', text: 'Books whose names hold the search' });
    section.style.cssText = 'flex: none; height: 180px; color: var(--text-muted); font: 12px sans-serif;';
  }
  const host = scroller.createDiv();
  const closed = vi.fn();
  const listed = { books: books.map((sha256) => ({ sha256, collectionId: 'Monsters' })) };
  const pictures = new Map(books.map((sha256, at) => [sha256, covers ? coverPicture(20 + at * 67) : '']));
  const drawn = new Set(covers ? books : []);
  const parts: LibraryFindParts = {
    shelf,
    library: { getSnapshot: () => listed, subscribe: () => () => undefined } as never,
    covers: { getSnapshot: () => drawn, subscribe: () => () => undefined, src: (sha256) => pictures.get(sha256) ?? '' },
    numbers: (held) => offsetNumbers(held.book.pageCount, PRINTED),
    closeManager: closed,
  };
  const searches = new LibrarySearches(parts);
  let remove: (() => void) | null = null;
  cleanup.push(() => remove?.(), () => shelf.release(), () => ground.remove());
  const search = (query: string): void => {
    remove = searches.search(query, 'Monsters', host);
  };
  const type = async (query: string, keyMs = 70): Promise<void> => {
    for (let typed = 1; typed <= query.length; typed++) {
      search(query.slice(0, typed));
      await settle(keyMs);
    }
  };
  return { location, scroller, host, closed, search, type };
}

export const rows = (host: HTMLElement, kind?: string): HTMLElement[] => [...host.querySelectorAll<HTMLElement>(`.asi-library-find__row${kind ? `[data-kind="${kind}"]` : ''}`)];
export const stale = (host: HTMLElement): boolean => host.querySelector('.asi-library-find[data-stale]') !== null;

export async function settled(host: HTMLElement, books: number): Promise<void> {
  for (let tries = 0; tries < 600 && (stale(host) || rows(host, 'book').length < books); tries++) await settle(10);
  await settle(300);
}

/** A colour as its red, green and blue from 0 to 1, and its alpha; computed styles give `rgb()`, `rgba()` or `color(srgb …)`. */
export function channels(colour: string): readonly [number, number, number, number] {
  const numbers = [...colour.matchAll(/-?[\d.]+/gu)].map((match) => Number(match[0]));
  const [r = 0, g = 0, b = 0, a = 1] = numbers;
  return colour.startsWith('color(') ? [r, g, b, a] : [r / 255, g / 255, b / 255, a];
}
