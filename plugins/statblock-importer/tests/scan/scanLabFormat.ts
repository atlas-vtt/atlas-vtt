import { wordsOfRuns } from '../../src/scan/layerWords';
import type { LayerLine, PageEdges, Rect, ScanBox, ScanPart, TextLook } from '../../src/scan/scanTypes';

/**
 * The files of the scan corpus (`scan-lab/cache/` in the corpus folder), which keep their records
 * under short keys, as the types the scan reader takes.
 */

interface CachedWord extends Rect {
  readonly t: string;
  readonly c: number;
}

interface CachedLine extends Rect {
  readonly t: string;
  readonly base?: number;
  readonly ws: readonly CachedWord[];
}

interface CachedLayerWord extends Rect {
  readonly t: string;
}

interface CachedPart {
  readonly role: 'header' | 'column';
  readonly r: Rect;
  readonly emb?: readonly CachedLayerWord[];
  readonly ocr: readonly CachedLine[];
  /** The second looks taken in the part: the place asked about, what was read there, and the kind of a look at text. */
  readonly looks?: readonly (CachedLayerWord & { readonly k?: TextLook })[];
  /** Set on the parts of a frame the statblock runs on in. */
  readonly continued?: true;
}

/** One box of `<book>.ocr.json`. */
export interface CachedBox {
  readonly page: number;
  readonly bi: number;
  readonly s: number;
  readonly box: Rect;
  readonly header: Rect | null;
  readonly columns: readonly Rect[];
  readonly parts: readonly CachedPart[];
  /** Set on a box found by its frame alone. */
  readonly unanchored?: true;
}

/** One page of `<book>.jsonl`: the embedded text layer, in page units. */
export interface CachedPage {
  readonly page: number;
  readonly w: number;
  readonly h: number;
  readonly lines: readonly {
    readonly b: readonly [number, number, number, number];
    readonly s: readonly { readonly t: string; readonly x1: number; readonly xs: readonly number[] }[];
  }[];
}

/** One page of `<book>.edges.json`; pages that were not rendered are null there. */
export interface CachedEdges {
  readonly page: number;
  readonly k: number;
  readonly w: number;
  readonly h: number;
  readonly v: readonly (Rect & { readonly kind: 'dip' | 'up' | 'down' })[];
  readonly hz: readonly Rect[];
}

function rectOf({ x0, y0, x1, y1 }: Rect): Rect {
  return { x0, y0, x1, y1 };
}

export function scanBoxOf(cached: CachedBox): ScanBox {
  return {
    page: cached.page,
    rect: rectOf(cached.box),
    scale: cached.s,
    parts: cached.parts.map((part) => ({
      role: part.role,
      rect: rectOf(part.r),
      layer: (part.emb ?? []).map((word) => ({ text: word.t, ...rectOf(word) })),
      ocr: part.ocr.map((line) => ({
        text: line.t,
        ...rectOf(line),
        baseline: line.base ?? line.y1,
        words: line.ws.map((word) => ({ text: word.t, confidence: word.c, ...rectOf(word) })),
      })),
      ...(part.looks ? { looks: part.looks.map((look) => ({ rect: rectOf(look), text: look.t, ...(look.k ? { kind: look.k } : {}) })) } : {}),
      ...(part.continued ? { continued: true as const } : {}),
    })),
    ...(cached.unanchored ? { unanchored: true as const } : {}),
  };
}

function cachedPartOf(part: ScanPart): CachedPart {
  return {
    role: part.role,
    r: rectOf(part.rect),
    emb: part.layer.map((word) => ({ t: word.text, ...rectOf(word) })),
    ocr: part.ocr.map((line) => ({
      t: line.text,
      ...rectOf(line),
      base: line.baseline,
      ws: line.words.map((word) => ({ t: word.text, c: word.confidence, ...rectOf(word) })),
    })),
    ...(part.looks ? { looks: part.looks.map((look) => ({ t: look.text, ...rectOf(look.rect), ...(look.kind ? { k: look.kind } : {}) })) } : {}),
    ...(part.continued ? { continued: true as const } : {}),
  };
}

/** A box as `<book>.ocr.json` keeps it; `indexOnPage` counts the boxes of its page. */
export function cachedBoxOf(box: ScanBox, indexOnPage: number): CachedBox {
  const own = box.parts.filter((part) => !part.continued);
  return {
    page: box.page,
    bi: indexOnPage,
    s: box.scale,
    box: rectOf(box.rect),
    header: own.filter((part) => part.role === 'header').map((part) => rectOf(part.rect))[0] ?? null,
    columns: own.filter((part) => part.role === 'column').map((part) => rectOf(part.rect)),
    parts: box.parts.map(cachedPartOf),
    ...(box.unanchored ? { unanchored: true as const } : {}),
  };
}

/** The text of `<book>.ocr.json` for these boxes, which `scanBoxesOf` reads back as they are. */
export function cachedBoxesText(boxes: readonly ScanBox[]): string {
  const onPage = new Map<number, number>();
  return JSON.stringify(boxes.map((box) => {
    const index = onPage.get(box.page) ?? 0;
    onPage.set(box.page, index + 1);
    return cachedBoxOf(box, index);
  }));
}

/** The boxes of `<book>.ocr.json`, given its text. */
export function scanBoxesOf(json: string): ScanBox[] {
  return (JSON.parse(json) as CachedBox[]).map(scanBoxOf);
}

export function layerLinesOf(page: CachedPage): LayerLine[] {
  return page.lines.map((line) => {
    const [x0, y0, x1, y1] = line.b;
    const runs = line.s.map((span) => ({ text: span.t, xs: span.xs, x1: span.x1 }));
    return { text: line.s.map((span) => span.t).join(''), x0, y0, x1, y1, words: wordsOfRuns(runs, y0, y1) };
  });
}

/** The pages of `<book>.jsonl`, given its text: one page a line, in page order. */
export function cachedPagesOf(jsonl: string): CachedPage[] {
  return jsonl.split('\n').filter(Boolean).map((line) => JSON.parse(line) as CachedPage);
}

/** The cache keeps no kind for horizontal runs, and finding boxes asks for none; they are handed on as lines. */
export function pageEdgesOf(cached: CachedEdges): PageEdges {
  return {
    scale: cached.k,
    width: cached.w,
    height: cached.h,
    vertical: cached.v.map((run) => ({ ...rectOf(run), kind: run.kind })),
    horizontal: cached.hz.map((run) => ({ ...rectOf(run), kind: 'dip' as const })),
  };
}

/** A page's edge runs as `<book>.edges.json` keeps them. */
export function cachedEdgesOf(edges: PageEdges, page: number): CachedEdges {
  return {
    page,
    k: edges.scale,
    w: edges.width,
    h: edges.height,
    v: edges.vertical.map((run) => ({ ...rectOf(run), kind: run.kind })),
    hz: edges.horizontal.map(rectOf),
  };
}
