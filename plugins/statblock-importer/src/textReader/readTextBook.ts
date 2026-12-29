import { artBoxesOf, lineStream } from '../detect/bookPages';
import { detectRecords } from '../detect/detectRecords';
import type { BookLine, BookPage, Detection } from '../detect/detectTypes';
import { analysePage } from '../pipeline/analysePage';
import { spanIndex } from '../pipeline/normaliseSpans';
import { pageGlyphs, type PageGlyphs } from '../pipeline/pageGlyphs';
import { bookStyles, bookSuspects, buildBookContext, NO_RULES, type BookRules } from '../pipeline/bookContext';
import { summarisePage, type PageSummary } from '../pipeline/summarise';
import { factsFromStyles } from './profile/bookFacts';
import { glyphRulesOf } from '../profiles/profileGlyphs';
import { matchProfiles } from './profile/profileMatch';
import type { OwnReading } from '../ownSchema/bookSchemaRecord';
import type { ReadingProfile } from '../profiles/profileTypes';
import type { Rect } from '../geometry/rect';
import type { PageContent } from '../source/pdfTypes';
import type { LayoutRead, TemplateInput } from './readLayout';
import { unpackOcrText, type OcrTextJson } from './ocr/ocrText';
import { withOcrText } from './ocr/textSource';

/**
 * A Book read by its text in one pass, where its PDF is open: every page's text first, which tells
 * the Book's fonts and so the glyph rules of the profile they match, then every page laid out with
 * them into one stream of lines with the records detection finds in them, which the worker reads with
 * `readLayout` and keeps for teaching. A page that cannot be read is passed over and listed.
 */

export interface TextPages {
  readonly count: number;
  /** What `use` makes of the page's content; null where the page cannot be read. Throws where the Book can be read no further. */
  read<T>(page: number, use: (content: PageContent) => T): T | null;
}

/** Where the reading is: at a page in one of its two passes over the pages, or at the work over the whole Book before and after the second. */
export type TextStep = { readonly pass: 'summary' | 'analyse'; readonly page: number } | { readonly pass: 'book' };

export interface TextBookRequest {
  readonly profiles: readonly ReadingProfile[];
  readonly templates: readonly TemplateInput[];
  /** Zero-based pages not to read (a page that hung the reader before). */
  readonly skip: readonly number[];
  /** The pages our recogniser read, whose text stands in for the PDF's own (`textSource`). */
  readonly ocr?: OcrTextJson | null;
  /** Reads a Book none of the profiles knows by what it prints, whatever the templates. */
  readonly own?: OwnReading | null;
}

/** A Book's pages laid out into one stream of lines, and the records detection finds in them. */
export interface LaidOutBook {
  readonly lines: readonly BookLine[];
  readonly detection: Detection;
  /** Zero-based pages passed over, those asked to be skipped included. */
  readonly skipped: readonly number[];
  /** Where the letters of a page stand, read anew from the page as it was laid out; `null` for a page passed over. */
  readonly glyphs: (page: number) => PageGlyphs | null;
  /** The small shapes and pictures a page draws, as signs among its words may be; read anew from the page. */
  readonly drawn?: (page: number) => readonly Rect[];
}

export interface TextBookReading {
  /** Null where the rules find no statblock in the Book's text. */
  readonly read: LayoutRead | null;
  /** Zero-based pages passed over, those asked to be skipped included. */
  readonly skipped: readonly number[];
}

/** The glyph remaps of the profile the Book's fonts are recognised as first, which the pages are laid out with. */
function rulesFor(summaries: readonly (PageSummary | null)[], profiles: readonly ReadingProfile[]): BookRules {
  const first = matchProfiles(profiles, factsFromStyles(bookStyles(summaries))).best;
  const profile = profiles.find((entry) => entry.id === first?.profileId);
  return profile ? { glyphs: glyphRulesOf(profile, bookSuspects(summaries)), hyphens: [] } : NO_RULES;
}

/** The raw spans of `page` (by index) the book's lines were read from. */
export function rawSpansRead(lines: readonly BookLine[], page: number): Set<number> {
  return new Set(lines.flatMap((line) => (line.page === page ? line.spans.flatMap((span) => span.raw.map(spanIndex)) : [])));
}

/** Longer than this (pt) nothing drawn is a sign among words, and shorter it is a dot of an ornament. */
const SIGN = [2, 40] as const;

function drawnShapes({ images, vectors }: PageContent): Rect[] {
  const shapes = [...images, ...vectors.filter((shape) => !shape.rectangle)].map(({ bbox }) => bbox);
  return shapes.filter(([x0, y0, x1, y1]) => Math.min(x1 - x0, y1 - y0) >= SIGN[0] && Math.max(x1 - x0, y1 - y0) <= SIGN[1]);
}

/** `step` hears where the laying out is before each step; it goes on once it resolves. */
export async function layOutTextBook(bookPages: TextPages, request: Pick<TextBookRequest, 'profiles' | 'skip' | 'ocr'>, step: (at: TextStep) => Promise<void>): Promise<LaidOutBook> {
  const pages = withOcrText(bookPages, unpackOcrText(request.ocr));
  const skipped = [...request.skip];
  const readPage = <T>(page: number, use: (content: PageContent) => T): T | null => {
    if (request.skip.includes(page)) return null;
    const read = pages.read(page, use);
    if (read === null && !skipped.includes(page)) skipped.push(page);
    return read;
  };
  const summaries: (PageSummary | null)[] = [];
  for (let page = 0; page < pages.count; page++) {
    await step({ pass: 'summary', page });
    summaries.push(readPage(page, summarisePage));
  }
  await step({ pass: 'book' });
  const context = buildBookContext(summaries, rulesFor(summaries, request.profiles));
  const laidOut: BookPage[] = [];
  for (let page = 0; page < pages.count; page++) {
    await step({ pass: 'analyse', page });
    const laid = summaries[page] ? readPage(page, (content): BookPage => ({ analysis: analysePage(content, context), art: artBoxesOf(content) })) : null;
    if (laid) laidOut.push(laid);
  }
  await step({ pass: 'book' });
  const lines = lineStream(laidOut);
  const glyphs = (page: number): PageGlyphs | null => {
    if (skipped.includes(page)) return null;
    return pages.read(page, (content) => pageGlyphs(content, context, rawSpansRead(lines, page)));
  };
  // Asked for number by number, and again with every word the user says of the book.
  const shapes = new Map<number, readonly Rect[]>();
  const drawn = (page: number): readonly Rect[] => {
    const own = shapes.get(page) ?? (skipped.includes(page) ? [] : pages.read(page, drawnShapes) ?? []);
    shapes.set(page, own);
    return own;
  };
  return { lines, detection: detectRecords(lines), skipped, glyphs, drawn };
}

