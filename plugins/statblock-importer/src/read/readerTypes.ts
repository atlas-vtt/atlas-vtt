import type { PageLayout } from './spreads';
import type { Rect } from '../geometry/rect';
import type { DraftPdf } from '../book/pdfRecord';
import type { BookmarkNames } from './bookmarks';
import type { PageCrop } from './pageCrop';

export type { CropInsets, PageCrop, PageCropMode } from './pageCrop';

/** What a book's reader keeps and reads: the record on disk, a page's text and links, and a place a link names. */

export const HIGHLIGHT_COLORS = ['yellow', 'green', 'blue', 'pink', 'purple'] as const;

export type HighlightColor = (typeof HIGHLIGHT_COLORS)[number];

export const PAGE_TONES = ['paper', 'sepia', 'dark'] as const;

export type PageTone = (typeof PAGE_TONES)[number];

export interface Highlight {
  readonly id: string;
  /** Zero-based. */
  readonly page: number;
  /** One box per line of the highlighted text, in page points (origin top left), as MuPDF reports the page. */
  readonly rects: readonly Rect[];
  readonly text: string;
  /** The name the user gave it; without one it is listed by its text. */
  readonly name?: string;
  /** The user's note on it, in Markdown, as typed; an empty note is none. */
  readonly note?: string;
  readonly color: HighlightColor;
  readonly createdAt: number;
}

/** One book's reading, kept beside its draft: the page it was left on, its bookmarks and highlights. */
export interface ReaderRecord {
  readonly version: 1;
  /** The PDF as last opened, so the library lists and finds a book that was read but never searched for statblocks. */
  readonly pdf: DraftPdf;
  /** Zero-based. */
  readonly page: number;
  /** Zero-based pages, in order, each once. */
  readonly bookmarks: readonly number[];
  /** The names given to bookmarks, by page. */
  readonly bookmarkNames: BookmarkNames;
  /** In the order they were made. */
  readonly highlights: readonly Highlight[];
  /**
   * How the book's panel shows it, the book's own choice: its pages one at a time or two side by side (two where never
   * chosen), and Zen mode, its pages alone (off where never chosen). Atlas's DM screen shows the book by its own rule.
   */
  readonly layout?: PageLayout;
  readonly zen?: boolean;
  /** In two pages, the first page has the second beside it, as a book printed with art across its first two pages (alone where never chosen). */
  readonly firstPagePaired?: true;
  /** Per-book reading tone independent of Obsidian's theme ('paper' when absent). */
  readonly tone?: PageTone;
  /** Per-book PDF layer visibility overrides keyed by layer name (only overrides differing from PDF defaults). */
  readonly layers?: Readonly<Record<string, boolean>>;
  /** Per-book margin cropping preference (omitted when off). */
  readonly crop?: PageCrop;
  /** The keys of the contents' entries opened by hand (`outlineFolds.ts`); every other entry is closed. */
  readonly contentsOpen?: readonly string[];
  /** The fields of its file this version does not know (a later one wrote them), written back as they were. */
  readonly unknown?: Readonly<Record<string, unknown>>;
}

/** An affine matrix `[a, b, c, d, e, f]`, as MuPDF and PDF write them. */
export type Matrix = readonly [number, number, number, number, number, number];

/** A line of a page's text: its characters and one box per character, in page points. */
export interface ReaderLine {
  readonly text: string;
  /** The index of the line's first character among the page's characters, counted over every line before it. */
  readonly first: number;
  /** Four numbers per character of `text`: `x0, y0, x1, y1`. */
  readonly boxes: readonly number[];
  readonly box: Rect;
  /** The writing direction as a unit vector; `[1, 0]` for text read left to right. */
  readonly dir: readonly [number, number];
}

/** Where a link of the PDF leads. */
export type LinkTarget =
  /** `top`: the height on the page, in page points, where the link's destination names one. */
  | { readonly kind: 'page'; readonly page: number; readonly top: number | null }
  | { readonly kind: 'url'; readonly url: string };

export interface ReaderLink {
  readonly rect: Rect;
  readonly target: LinkTarget;
}

/** What the reader draws over a page: its text to select and its links. */
export interface ReaderPage {
  readonly lines: readonly ReaderLine[];
  readonly links: readonly ReaderLink[];
  /** From PDF user space to page space; `null` where the page has none (no PDF page). */
  readonly toPage: Matrix | null;
}

/** A box of a page, in page points. */
export interface PagePart {
  /** Zero-based. */
  readonly page: number;
  readonly rect: Rect;
}

/** A place in a book as a link names it: a page, the height to show it at, and a highlight's box and colour. */
export interface BookPlace {
  /** Zero-based. */
  readonly page: number;
  /** In PDF user space. */
  readonly top: number | null;
  /** `[left, bottom, right, top]` in PDF user space. */
  readonly rect: readonly [number, number, number, number] | null;
  readonly color: HighlightColor | null;
  /** The height to show in page points, where the place comes from another view of the book rather than a link. */
  readonly pageTop?: number | null;
  /** The frame of a printed statblock, every part of it in page points: outlined until the user goes on. */
  readonly frame?: readonly PagePart[];
}
