import { isPlainRecord } from '../atlasModel/statblocks/values/fieldValueOf';
import type { Rect } from '../geometry/rect';
import { seenPdf, type DraftPdf } from '../book/pdfRecord';
import { bookmarkNamesOf, bookmarksOf, keptName, namedBookmark, toggledBookmark } from './bookmarks';
import { pdfOf } from '../book/pdfRecord';
import { listOf, rectOf } from '../store/fileParse';
import type { PageLayout } from './spreads';
import { cropOf, sameCrop } from './pageCrop';
import { openEntriesOf, withOpenEntry } from './outlineFolds';
import { HIGHLIGHT_COLORS, type Highlight, type HighlightColor, type PageCrop, type PageTone, type ReaderRecord } from './readerTypes';

/** A book's reader record: made, read back from its file as untrusted data, taken over from a draft, and changed. Pure. */

export type ReaderAction =
  /** The page now looked at, zero-based. */
  | { readonly type: 'view'; readonly page: number }
  /** The book's panel shows its pages one at a time or two side by side. */
  | { readonly type: 'layout'; readonly layout: PageLayout }
  /** The book's panel shows its pages alone (Zen mode), or with its bars. */
  | { readonly type: 'zen'; readonly zen: boolean }
  /** In two pages, the first page stands beside the second, or alone on the right. */
  | { readonly type: 'firstPagePaired'; readonly firstPagePaired: boolean }
  /** Per-book page reading tone independent of Obsidian's theme. */
  | { readonly type: 'tone'; readonly tone: PageTone }
  /** Per-book PDF layer overrides (keyed by layer name; empty clears all overrides). */
  | { readonly type: 'layers'; readonly layers: Readonly<Record<string, boolean>> }
  /** Per-book margin cropping preference ('off' clears persisted crop). */
  | { readonly type: 'crop'; readonly crop: PageCrop }
  /** An entry of the contents opened or closed by hand, by its key. */
  | { readonly type: 'contentsOpen'; readonly key: string; readonly open: boolean }
  | { readonly type: 'toggleBookmark'; readonly page: number }
  /** An empty name takes the bookmark's name away. */
  | { readonly type: 'nameBookmark'; readonly page: number; readonly name: string }
  /**
   * A new highlight. A text is highlighted once: each highlight it shares text with (`over`) keeps only the stretches
   * left of it (`pieces`, none where the new one covers it whole).
   */
  | { readonly type: 'highlight'; readonly highlight: Highlight; readonly over?: readonly HighlightRest[] }
  | { readonly type: 'recolor'; readonly id: string; readonly color: HighlightColor }
  /** An empty name takes the highlight's name away: it is listed by its text again. */
  | { readonly type: 'nameHighlight'; readonly id: string; readonly name: string }
  /** A note with nothing but blanks in it takes the highlight's note away. */
  | { readonly type: 'noteHighlight'; readonly id: string; readonly note: string }
  | { readonly type: 'unhighlight'; readonly id: string }
  /** The PDF as it was just opened: its name and place in the vault may have changed. */
  | { readonly type: 'seen'; readonly pdf: DraftPdf };

/** What a new highlight leaves of the highlight `id`: the stretches of its text it does not cover. */
export interface HighlightRest {
  readonly id: string;
  readonly pieces: readonly Pick<Highlight, 'rects' | 'text'>[];
}

/** The longest note kept: a note of a highlight, not a book. */
const NOTE_MAX = 20_000;

/** A note as it is kept: as typed, but none where it holds nothing but blanks. */
function keptNote(note: string): string {
  return note.trim() === '' ? '' : note.slice(0, NOTE_MAX);
}

/** `highlight` with `note`, or without any where it is empty. */
function noted(highlight: Highlight, note: string): Highlight {
  const { note: _before, ...rest } = highlight;
  const kept = keptNote(note);
  return kept ? { ...rest, note: kept } : rest;
}

/**
 * The highlights as `made` leaves them: each itself, or the stretches of it `made` does not cover. The first stretch
 * keeps the highlight's id, name and note. A further one is a highlight of its own, named after `made`, with no note,
 * whose id is new: a stretch split again would else take the id its sibling was given the first time.
 */
function besideNew(highlights: readonly Highlight[], over: readonly HighlightRest[], made: Highlight): Highlight[] {
  const taken = new Set([...highlights.map((each) => each.id), made.id]);
  let count = 0;
  const fresh = (): string => {
    let id: string;
    do id = `${made.id}-${++count}`; while (taken.has(id));
    taken.add(id);
    return id;
  };
  return highlights.flatMap((highlight) => {
    const rest = over.find((each) => each.id === highlight.id);
    if (!rest) return [highlight];
    const { name: _name, note: _note, ...unnamed } = highlight;
    return rest.pieces.filter((piece) => piece.rects.length > 0).map((piece, index) => (
      index === 0 ? { ...highlight, rects: piece.rects, text: piece.text } : { ...unnamed, id: fresh(), rects: piece.rects, text: piece.text }
    ));
  });
}

/** What a book's draft kept of its reading before the reader had its own record. */
export interface DraftReading {
  readonly page: number;
  readonly bookmarks: readonly number[];
}

function pageOf(value: unknown, pageCount: number): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < pageCount ? value : null;
}

/** A new record, also for a book read for statblocks before, with the page and bookmarks its draft kept. */
export function newReaderRecord(pdf: DraftPdf, fromDraft: DraftReading | null = null): ReaderRecord {
  return { version: 1, pdf, page: fromDraft?.page ?? 0, bookmarks: fromDraft?.bookmarks ?? [], bookmarkNames: {}, highlights: [] };
}

/** The page and bookmarks a draft file kept, read from its text; `null` where it is no draft. */
export function draftReadingOf(text: string, pageCount: number): DraftReading | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isPlainRecord(raw)) return null;
  return { page: pageOf(raw.lastPage, pageCount) ?? 0, bookmarks: bookmarksOf(raw.bookmarks, pageCount) };
}

function highlightOf(value: unknown, pageCount: number): Highlight | null {
  if (!isPlainRecord(value) || typeof value.id !== 'string' || typeof value.text !== 'string' || typeof value.createdAt !== 'number') return null;
  const page = pageOf(value.page, pageCount);
  const color = HIGHLIGHT_COLORS.find((each) => each === value.color);
  const rects = listOf(value.rects, rectOf);
  if (page === null || !color || !rects || rects.length === 0) return null;
  const name = typeof value.name === 'string' ? keptName(value.name) : '';
  const note = typeof value.note === 'string' ? keptNote(value.note) : '';
  return { id: value.id, page, rects, text: value.text, ...(name ? { name } : {}), ...(note ? { note } : {}), color, createdAt: value.createdAt };
}

const RECORD_KEYS: ReadonlySet<string> = new Set(['version', 'pdf', 'page', 'bookmarks', 'bookmarkNames', 'highlights', 'layout', 'zen', 'firstPagePaired', 'tone', 'layers', 'crop', 'contentsOpen']);

function layersOf(value: unknown): Readonly<Record<string, boolean>> | null {
  if (!isPlainRecord(value)) return null;
  const entries = Object.entries(value).filter(([key, visible]) => key.trim() !== '' && typeof visible === 'boolean') as [string, boolean][];
  return entries.length > 0 ? Object.fromEntries(entries) : null;
}

function sameLayers(a: Readonly<Record<string, boolean>> | undefined, b: Readonly<Record<string, boolean>> | null): boolean {
  const left = a ? Object.entries(a) : [];
  const right = b ? Object.entries(b) : [];
  return left.length === right.length && left.every(([key, value]) => b?.[key] === value);
}

export function parseReaderRecord(text: string, sha256: string): ReaderRecord | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isPlainRecord(raw) || raw.version !== 1 || !isPlainRecord(raw.pdf)) return null;
  const pdf = pdfOf(raw.pdf, sha256);
  if (!pdf) return null;
  // A highlight that is no longer one of the book's is left out; the rest stay.
  const highlights = Array.isArray(raw.highlights) ? raw.highlights.flatMap((each: unknown) => highlightOf(each, pdf.pageCount) ?? []) : [];
  const bookmarks = bookmarksOf(raw.bookmarks, pdf.pageCount);
  const unknown = Object.fromEntries(Object.entries(raw).filter(([key]) => !RECORD_KEYS.has(key)));
  const layout = raw.layout === 'single' || raw.layout === 'spread' ? raw.layout : null;
  const tone = raw.tone === 'sepia' || raw.tone === 'dark' ? raw.tone : null;
  const layers = layersOf(raw.layers);
  const crop = cropOf(raw.crop);
  const contentsOpen = openEntriesOf(raw.contentsOpen);
  return {
    version: 1, pdf, page: pageOf(raw.page, pdf.pageCount) ?? 0, bookmarks, bookmarkNames: bookmarkNamesOf(raw.bookmarkNames, bookmarks), highlights,
    ...(layout ? { layout } : {}), ...(raw.zen === true ? { zen: true } : {}), ...(raw.firstPagePaired === true ? { firstPagePaired: true } : {}), ...(tone ? { tone } : {}), ...(layers ? { layers } : {}), ...(crop ? { crop } : {}), ...(contentsOpen ? { contentsOpen } : {}), ...(Object.keys(unknown).length > 0 ? { unknown } : {}),
  };
}

/** The record as its file holds it: the fields this version does not know beside its own. */
export function readerFile({ unknown, ...record }: ReaderRecord): object {
  return { ...unknown, ...record };
}

/**
 * `made` with the notes of the highlights it covers whole, after its own: they were written on its text, and a note is
 * never lost unasked. A highlight it leaves a stretch of keeps its note there.
 */
function withNotesTaken(highlights: readonly Highlight[], over: readonly HighlightRest[], made: Highlight): Highlight {
  const covered = highlights.filter((each) => each.note && over.some((rest) => rest.id === each.id && !rest.pieces.some((piece) => piece.rects.length > 0)));
  if (covered.length === 0) return made;
  return noted(made, [made.note ?? '', ...covered.map((each) => each.note ?? '')].filter((note) => note.trim() !== '').join('\n\n'));
}

function onBook(record: ReaderRecord, page: number): boolean {
  return Number.isInteger(page) && page >= 0 && page < record.pdf.pageCount;
}

function withRects(highlight: Highlight): boolean {
  return highlight.rects.length > 0 && highlight.rects.every((rect: Rect) => rect.every(Number.isFinite));
}

export function readerReducer(record: ReaderRecord, action: ReaderAction): ReaderRecord {
  switch (action.type) {
    case 'view':
      return action.page === record.page || !onBook(record, action.page) ? record : { ...record, page: action.page };
    case 'layout':
      return (record.layout ?? 'spread') === action.layout ? record : { ...record, layout: action.layout };
    case 'zen': {
      if ((record.zen ?? false) === action.zen) return record;
      const { zen: _was, ...rest } = record;
      return action.zen ? { ...rest, zen: true } : rest;
    }
    case 'firstPagePaired': {
      if ((record.firstPagePaired ?? false) === action.firstPagePaired) return record;
      const { firstPagePaired: _was, ...rest } = record;
      return action.firstPagePaired ? { ...rest, firstPagePaired: true } : rest;
    }
    case 'tone': {
      if ((record.tone ?? 'paper') === action.tone) return record;
      const { tone: _was, ...rest } = record;
      return action.tone === 'paper' ? rest : { ...rest, tone: action.tone };
    }
    case 'layers': {
      const next = layersOf(action.layers);
      if (sameLayers(record.layers, next)) return record;
      const { layers: _was, ...rest } = record;
      return next ? { ...rest, layers: next } : rest;
    }
    case 'crop': {
      const next = cropOf(action.crop);
      if (sameCrop(record.crop, next)) return record;
      const { crop: _was, ...rest } = record;
      return next ? { ...rest, crop: next } : rest;
    }
    case 'contentsOpen': {
      const was = record.contentsOpen ?? [];
      const next = withOpenEntry(was, action.key, action.open);
      if (next === was) return record;
      const { contentsOpen: _was, ...rest } = record;
      return next.length > 0 ? { ...rest, contentsOpen: next } : rest;
    }
    // A bookmark taken off takes its name with it.
    case 'toggleBookmark':
      return onBook(record, action.page) ? { ...record, bookmarks: toggledBookmark(record.bookmarks, action.page), bookmarkNames: namedBookmark(record.bookmarkNames, action.page, '') } : record;
    case 'nameBookmark': {
      const names = record.bookmarks.includes(action.page) ? namedBookmark(record.bookmarkNames, action.page, action.name) : record.bookmarkNames;
      return names[action.page] === record.bookmarkNames[action.page] ? record : { ...record, bookmarkNames: names };
    }
    case 'highlight':
      return onBook(record, action.highlight.page) && withRects(action.highlight) && !record.highlights.some((each) => each.id === action.highlight.id)
        ? { ...record, highlights: [...besideNew(record.highlights, action.over ?? [], action.highlight), withNotesTaken(record.highlights, action.over ?? [], action.highlight)] }
        : record;
    case 'noteHighlight':
      return record.highlights.some((each) => each.id === action.id && (each.note ?? '') !== keptNote(action.note))
        ? { ...record, highlights: record.highlights.map((each) => (each.id === action.id ? noted(each, action.note) : each)) }
        : record;
    case 'recolor':
      return record.highlights.some((each) => each.id === action.id && each.color !== action.color)
        ? { ...record, highlights: record.highlights.map((each) => (each.id === action.id ? { ...each, color: action.color } : each)) }
        : record;
    case 'nameHighlight': {
      const name = keptName(action.name);
      const named = (each: Highlight): Highlight => {
        const { name: _before, ...rest } = each;
        return name === '' ? rest : { ...rest, name };
      };
      return record.highlights.some((each) => each.id === action.id && (each.name ?? '') !== name)
        ? { ...record, highlights: record.highlights.map((each) => (each.id === action.id ? named(each) : each)) }
        : record;
    }
    case 'unhighlight':
      return record.highlights.some((each) => each.id === action.id) ? { ...record, highlights: record.highlights.filter((each) => each.id !== action.id) } : record;
    case 'seen': {
      const pdf = seenPdf(record.pdf, action.pdf);
      return pdf === record.pdf ? record : { ...record, pdf };
    }
  }
}
