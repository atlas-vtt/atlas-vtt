import { anchorsOf, mayHoldStatblocks, type Anchor } from './anchors';
import { cutBands, readFrames } from './boxBands';
import type { FieldPlaces } from './fiveE/fieldPlaces';
import { readStatblock } from './fiveE/readStatblock';
import { boxesAround, inReadingOrder, usualWidths } from './pixels/boxAround';
import { downsample } from './pixels/downsample';
import { pageEdges } from './pixels/edgeRuns';
import { areaOf, scaled, sharedArea } from './rects';
import type { GrayImage, LayerLine, OcrEngine, PageEdges, Rect, ScanBox, ScanRecord, WordCounts } from './scanTypes';
import { bookContext, layerWordCounts, type PageVocabulary } from './vocabulary';

/** The width of the picture a page's boxes are found in: enough for a border one point thick. */
export const EDGE_RASTER_WIDTH = 1100;
/** The width a page is rendered at, to be recognised: small print needs about this much. */
export const OCR_RASTER_WIDTH = 2500;
/** How many pages are worked on at once unless told otherwise; as many page rasters are held at most. */
const PAGES_IN_FLIGHT = 4;

/** A scanned book, page by page (page indices start at 0). */
export interface ScanSource {
  pageCount(): number;
  /** In page units. */
  pageSize(page: number): { width: number; height: number };
  /** The embedded text layer, in page units. */
  layerLines(page: number): Promise<LayerLine[]>;
  /** The whole page as a picture `width` pixels wide: `EDGE_RASTER_WIDTH` to find its boxes, `OCR_RASTER_WIDTH` to read them. */
  renderGray(page: number, width: number): Promise<GrayImage>;
}

export interface ScanOptions {
  readonly signal?: AbortSignal;
  /** Called with each page before it is looked at, in page order. */
  onPage?(page: number): void;
  /** How many pages are worked on at once (4 unless given); as many page rasters are held at most. */
  readonly pagesInFlight?: number;
  /**
   * Renders each page once, at the recogniser's width, and finds its boxes in a picture averaged
   * from that one, where otherwise the source renders a small picture too. It saves a render per
   * page; but the tops and bottoms of boxes are found from single rows of pixels, and in the
   * averaged picture a few of them (about one box in twenty-five) come out elsewhere.
   */
  readonly renderOnce?: boolean;
  /**
   * The widths the book's statblock boxes usually have, in pixels of the raster the boxes are found
   * in, where they are known beforehand. Without them they are learnt from the pages scanned so far.
   */
  readonly usualWidths?: readonly number[];
  /** Where an earlier scan of the book stopped: this one begins there, knowing what the pages before taught. */
  readonly from?: ScanResume;
  /**
   * Called once a page and every page before it are done and its boxes handed out, with the widths
   * of the boxes met up to it: what a scan that begins after it needs (`from`).
   */
  onPageDone?(page: number, widths: readonly number[]): void;
}

/** A scan going on from an earlier one: its first page, and the widths of the boxes met on the pages before. */
export interface ScanResume {
  readonly page: number;
  readonly widths: readonly number[];
}

/** A statblock as read, with the box it was read from and where in it each value was read. */
export interface BoxRecord extends ScanRecord {
  readonly box: ScanBox;
  readonly places?: FieldPlaces;
}

/** The boxes without those that lie, by more than half, on a box of the same page that came before them. */
function distinctBoxes(boxes: readonly ScanBox[]): ScanBox[] {
  const out: ScanBox[] = [];
  for (const box of boxes) {
    if (!out.some((other) => other.page === box.page && sharedArea(other.rect, box.rect) > 0.5 * areaOf(box.rect))) out.push(box);
  }
  return out;
}

/** The widths of the statblock boxes met so far, from which the book's usual widths are told. */
class WidthsSoFar {
  private readonly widths: number[];
  /** How many widths were met once each page had its turn. */
  private readonly after = new Map<number, number>();

  constructor(private readonly known: readonly number[] | undefined, learnt: readonly number[] = []) {
    this.widths = [...learnt];
  }

  /** The usual widths once a page's own boxes, found without them, have been counted in. */
  with(page: number, anchored: readonly Rect[]): readonly number[] {
    if (!this.known) this.widths.push(...anchored.map((box) => box.x1 - box.x0));
    this.after.set(page, this.widths.length);
    return this.known ?? usualWidths(this.widths);
  }

  /** The widths met up to and with `page`, which has had its turn. */
  upTo(page: number): readonly number[] {
    return this.widths.slice(0, this.after.get(page) ?? this.widths.length);
  }
}

/** A page that may hold statblocks, looked over for its edges and anchors. */
interface PreparedPage {
  readonly lines: readonly LayerLine[];
  readonly edges: PageEdges;
  readonly anchors: readonly Anchor[];
  /** The page at the recogniser's width, where the edges were found in a picture averaged from it. */
  raster: GrayImage | null;
}

/**
 * The page's edges and anchors, if its text layer shows a sign of a statblock. The edges are found
 * in a small picture of the page: one the source renders, or, with `renderOnce`, one averaged from
 * the picture the recogniser will read.
 */
async function preparePage(source: ScanSource, page: number, renderOnce: boolean, signal: AbortSignal): Promise<PreparedPage | null> {
  const lines = await source.layerLines(page);
  signal.throwIfAborted();
  if (!mayHoldStatblocks(lines)) return null;
  const raster = renderOnce ? await source.renderGray(page, OCR_RASTER_WIDTH) : null;
  const overview = raster ? downsample(raster, EDGE_RASTER_WIDTH) : await source.renderGray(page, EDGE_RASTER_WIDTH);
  signal.throwIfAborted();
  const edges = pageEdges(overview, overview.width / source.pageSize(page).width);
  return { lines, edges, anchors: anchorsOf(lines, edges.scale), raster };
}

/** What a page's scan needs beside the page: where to get it, how, and its turn at what is learnt in page order. */
interface PageScan {
  readonly source: ScanSource;
  readonly ocr: OcrEngine;
  readonly renderOnce: boolean;
  readonly signal: AbortSignal;
  /**
   * Asked for the page's turn in page order: handed the page's anchored boxes, found without usual
   * widths, it answers with the widths to find the page's boxes with.
   */
  readonly usualWidthsFor: (page: number, anchored: Promise<readonly Rect[]>) => Promise<readonly number[]>;
}

/** The statblock boxes of one page. */
async function scanPage(page: number, { source, ocr, renderOnce, signal, usualWidthsFor }: PageScan): Promise<ScanBox[]> {
  const preparing = preparePage(source, page, renderOnce, signal);
  const usual = await usualWidthsFor(page, preparing.then((prepared) => (prepared ? boxesAround(prepared.anchors, prepared.edges).filter((box) => !box.continuation) : [])));
  const prepared = await preparing;
  signal.throwIfAborted();
  if (!prepared) return [];
  const found = inReadingOrder(boxesAround(prepared.anchors, prepared.edges, usual), prepared.edges.width);
  if (!found.length) return [];
  const raster = prepared.raster ?? await source.renderGray(page, OCR_RASTER_WIDTH);
  signal.throwIfAborted();
  const scale = raster.width / source.pageSize(page).width;
  const factor = raster.width / prepared.edges.width;
  const cut = cutBands(found.map((box) => ({ rect: scaled(box, factor), continuation: box.continuation })), prepared.lines, raster, scale);
  // the whole page is needed no longer: only the bands go on to the recogniser
  prepared.raster = null;
  return readFrames(page, cut, scale, prepared.lines, ocr, signal);
}

/**
 * Every statblock box of a scanned book, in reading order. A page is looked at only if its text
 * layer shows a sign of a statblock; then the box around each such sign is found in a small picture
 * of the page, with the frames beside them a statblock may run on in, and each band of each box is
 * cut from a large picture of the page, cleaned and recognised. The large picture is given up as
 * soon as the bands are cut. Each box is then read once, and the numbers that reading could not
 * make sure of are looked at again in the bands' pictures (`secondLook.ts`), where the recogniser
 * can.
 *
 * Several pages are worked on at once, and their boxes are handed out in page order: a page's when
 * it and every page before it are done. What depends on the pages before a page (the usual widths)
 * is settled in page order too. When a page fails, the boxes of the pages before it are still
 * handed out; then the work under way is let come to rest and the failure is thrown.
 */
export async function* scanBoxes(source: ScanSource, ocr: OcrEngine, options: ScanOptions = {}): AsyncGenerator<ScanBox, void, undefined> {
  const pages = source.pageCount();
  const inFlight = Math.max(1, Math.floor(options.pagesInFlight ?? PAGES_IN_FLIGHT));
  const widths = new WidthsSoFar(options.usualWidths, options.from?.widths);
  const stop = new AbortController();
  const halt = (): void => stop.abort(options.signal?.reason);
  options.signal?.addEventListener('abort', halt, { once: true });
  if (options.signal?.aborted) halt();
  /** Resolves when every page started so far has had its turn at the usual widths. */
  let turn: Promise<void> = Promise.resolve();
  const inPageOrder = (page: number, anchored: Promise<readonly Rect[]>): Promise<readonly number[]> => {
    const mine = turn.then(() => anchored).then((boxes) => widths.with(page, boxes));
    turn = mine.then(() => undefined, () => undefined);
    return mine;
  };
  const scan: PageScan = { source, ocr, renderOnce: options.renderOnce ?? false, signal: stop.signal, usualWidthsFor: inPageOrder };
  const underWay: { readonly page: number; readonly boxes: Promise<ScanBox[]> }[] = [];
  let next = Math.max(0, options.from?.page ?? 0);
  try {
    for (;;) {
      while (next < pages && underWay.length < inFlight && !stop.signal.aborted) {
        options.onPage?.(next);
        const page = next++;
        const started = scanPage(page, scan);
        // a failure is thrown when the page's turn comes; until then it must not count as unhandled
        started.catch(() => undefined);
        underWay.push({ page, boxes: started });
      }
      stop.signal.throwIfAborted();
      const first = underWay.shift();
      if (!first) return;
      yield* await first.boxes;
      options.onPageDone?.(first.page, widths.upTo(first.page));
    }
  } finally {
    options.signal?.removeEventListener('abort', halt);
    stop.abort();
    await Promise.allSettled(underWay.map((each) => each.boxes));
  }
}

/** The layer's words of every page a box stands on and of the pages beside it. */
export async function pageVocabulary(source: ScanSource, boxes: readonly ScanBox[]): Promise<PageVocabulary> {
  const pages = new Map<number, WordCounts>();
  const count = source.pageCount();
  for (const box of boxes) {
    for (const page of [box.page - 1, box.page, box.page + 1]) {
      if (page < 0 || page >= count || pages.has(page)) continue;
      pages.set(page, layerWordCounts((await source.layerLines(page)).map((line) => line.text)));
    }
  }
  return pages;
}

/** Reads every box of a book, each with what the pages around it and the book's other statblocks spell. */
export function readBook(boxes: readonly ScanBox[], pages: PageVocabulary): BoxRecord[] {
  const contextFor = bookContext(boxes, pages);
  return distinctBoxes(boxes).map((box) => {
    const { fields, flags, places } = readStatblock(box.parts, contextFor(box));
    return { box, fields, flags, places };
  });
}
