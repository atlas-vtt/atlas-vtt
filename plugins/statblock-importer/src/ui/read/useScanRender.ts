import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import type { PdfDocument } from '../../book/pdfDocument';
import type { Rect } from '../../geometry/rect';
import { scaleStep } from '../../worker/bitmapCache';
import type { PageBitmap } from '../../worker/protocol';
import { isBitmapDrawable } from '../common/BitmapCanvas';
import { useBookSession } from '../panel/PanelContext';

/** Latest live full-page render seen at any scale per document, scoped to the document's render revision. */
const anyScalePages = new WeakMap<object, { revision: number; pages: Map<number, PageBitmap> }>();

const NO_SUBSCRIBE = (): (() => void) => () => undefined;
const ZERO_REVISION = (): number => 0;

/** Subscribes to `document`'s render revision so visible pages re-render when PDF layers change. */
export function useRenderRevision(document: Pick<PdfDocument, 'renderRevision' | 'subscribeRenders'>): number {
  return useSyncExternalStore(document.subscribeRenders ?? NO_SUBSCRIBE, document.renderRevision ?? ZERO_REVISION);
}

function rememberPageBitmap(document: object, revision: number, page: number, bitmap: PageBitmap): void {
  if (!isBitmapDrawable(bitmap)) return;
  let entry = anyScalePages.get(document);
  if (!entry || entry.revision !== revision) {
    entry = { revision, pages: new Map() };
    anyScalePages.set(document, entry);
  }
  entry.pages.set(page, bitmap);
}

function cachedAnyScale(document: object, revision: number, page: number): PageBitmap | null {
  const entry = anyScalePages.get(document);
  if (!entry || entry.revision !== revision) return null;
  const bitmap = entry.pages.get(page) ?? null;
  return bitmap && isBitmapDrawable(bitmap) ? bitmap : null;
}

/** The render scale for `cssWidth` CSS pixels of a region `pointsWide` points wide. */
export function renderScale(cssWidth: number, pointsWide: number, pixelRatio: number): number {
  return cssWidth > 0 && pointsWide > 0 ? scaleStep((cssWidth * pixelRatio) / pointsWide) : 0;
}

/**
 * A page (`rect` null) or a region of it rendered at `scale` by the job's worker. One the cache holds
 * is there at once, so a page shown again draws in the same frame; the request stops when the
 * component lets go. When `delayMs > 0` (during rapid scrubbing), an uncached render waits `delayMs`
 * before entering the worker queue so skipped pages never waste worker time.
 */
export function useScanRender(page: number, rect: Rect | null, scale: number, delayMs = 0): PageBitmap | null {
  const job = useBookSession();
  const revision = useRenderRevision(job.document);
  const key = `${revision}|${page}|${rect ? rect.join(',') : 'page'}|${scale}`;
  const [shown, setShown] = useState<{ readonly key: string; readonly bitmap: PageBitmap } | null>(null);
  const cached = scale > 0 ? job.document.cachedPageImage(page, rect, scale) : null;
  const ready = cached !== null;
  useEffect(() => {
    if (scale <= 0 || ready) return undefined;
    const controller = new AbortController();
    let timer: number | null = null;
    const start = (): void => {
      job.document.pageImage(page, rect, scale, controller.signal).then((bitmap) => {
        if (!controller.signal.aborted) setShown({ key, bitmap });
      }, () => undefined);
    };
    if (delayMs > 0) timer = window.setTimeout(start, delayMs);
    else start();
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      controller.abort();
    };
    // `key` stands for the revision, the page, the region and the scale.
  }, [job, key, ready, delayMs]);
  return cached ?? (shown?.key === key ? shown.bitmap : null);
}

/** A live page bitmap paired with the page index it was rendered from, so tone metadata stays aligned during fallback. */
export interface RenderedPage {
  readonly bitmap: PageBitmap;
  readonly page: number;
}

/**
 * A page rendered at `scale`. Until that render is there, the page keeps the bitmap it showed last
 * (drawn larger or smaller), else the one rendered ahead at `base`, else any previously cached scale
 * of this page, else the last page shown in the same slot (`slotFallback`), so zooming or flipping
 * faster than MuPDF can render never flashes a dark or empty page.
 */
export function usePageRender(
  page: number,
  scale: number,
  base: number,
  delayMs = 0,
  slotFallback?: RefObject<RenderedPage | null>,
): RenderedPage | null {
  const job = useBookSession();
  const revision = useRenderRevision(job.document);
  const sharp = useScanRender(page, null, scale, delayMs);
  const held = useRef<{ readonly revision: number; readonly page: number; readonly bitmap: PageBitmap } | null>(null);
  const liveSharp = sharp && isBitmapDrawable(sharp) ? sharp : null;
  if (liveSharp) held.current = { revision, page, bitmap: liveSharp };
  const liveHeld = held.current && held.current.revision === revision && held.current.page === page && isBitmapDrawable(held.current.bitmap) ? held.current.bitmap : null;
  const baseCached = base > 0 ? job.document.cachedPageImage(page, null, base) : null;
  const liveBase = baseCached && isBitmapDrawable(baseCached) ? baseCached : null;
  const docAny = !liveSharp && !liveHeld && !liveBase ? job.document.cachedAnyPageImage?.(page) ?? null : null;
  const liveDocAny = docAny && isBitmapDrawable(docAny) ? docAny : null;
  const own = liveSharp ?? liveHeld ?? liveBase ?? cachedAnyScale(job.document, revision, page) ?? liveDocAny;
  if (own) {
    rememberPageBitmap(job.document, revision, page, own);
    const rendered: RenderedPage = { bitmap: own, page };
    if (slotFallback) slotFallback.current = rendered;
    return rendered;
  }
  const previous = slotFallback?.current ?? null;
  return previous && isBitmapDrawable(previous.bitmap) ? previous : null;
}

/** `value` once it has stayed `ms` without changing, so a zoom under way asks for no render at each step; the first at once. */
export function useSettled(value: number, ms: number): number {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (settled === value) return undefined;
    if (settled <= 0 || ms <= 0) {
      setSettled(value);
      return undefined;
    }
    const timer = window.setTimeout(() => setSettled(value), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms, settled]);
  return settled > 0 && ms > 0 ? settled : value;
}

/**
 * Renders `pages` ahead into the cache after `delayMs` so rapid page flipping never clogs the worker with stale
 * preloads. A page asked for again before the old request is let go shares it: an already-started request is let go a
 * turn later, once whoever shows the page has asked.
 */
export function usePreload(pages: readonly number[], scale: number, delayMs = 0): void {
  const job = useBookSession();
  const revision = useRenderRevision(job.document);
  const key = pages.join(',');
  useEffect(() => {
    if (scale <= 0 || pages.length === 0) return undefined;
    const controller = new AbortController();
    let started = false;
    let timer: number | null = null;
    const run = (): void => {
      started = true;
      for (const page of pages) job.document.pageImage(page, null, scale, controller.signal).catch(() => undefined);
    };
    if (delayMs > 0) timer = window.setTimeout(run, delayMs);
    else run();
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      if (started) window.setTimeout(() => controller.abort(), 0);
    };
    // `key` stands for the pages.
  }, [job, revision, key, scale, delayMs]);
}
