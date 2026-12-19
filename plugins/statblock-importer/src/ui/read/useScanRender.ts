import { useEffect, useState, type RefObject } from 'react';
import type { Rect } from '../../geometry/rect';
import { scaleStep } from '../../worker/bitmapCache';
import type { PageBitmap } from '../../worker/protocol';
import { isBitmapDrawable } from '../common/BitmapCanvas';
import { useBookSession } from '../panel/PanelContext';

/** Latest live full-page render seen at any scale per document, so pages reuse any cached scale before falling back. */
const anyScalePages = new WeakMap<object, Map<number, PageBitmap>>();

function rememberPageBitmap(document: object, page: number, bitmap: PageBitmap): void {
  if (!isBitmapDrawable(bitmap)) return;
  let pages = anyScalePages.get(document);
  if (!pages) {
    pages = new Map();
    anyScalePages.set(document, pages);
  }
  pages.set(page, bitmap);
}

function cachedAnyScale(document: object, page: number): PageBitmap | null {
  const bitmap = anyScalePages.get(document)?.get(page) ?? null;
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
  const key = `${page}|${rect ? rect.join(',') : 'page'}|${scale}`;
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
    // `key` stands for the page, the region and the scale.
  }, [job, key, ready, delayMs]);
  return cached ?? (shown?.key === key ? shown.bitmap : null);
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
  slotFallback?: RefObject<PageBitmap | null>,
): PageBitmap | null {
  const job = useBookSession();
  const sharp = useScanRender(page, null, scale, delayMs);
  const [held, setHeld] = useState<PageBitmap | null>(null);
  useEffect(() => {
    if (sharp && isBitmapDrawable(sharp)) setHeld(sharp);
  }, [sharp]);
  const liveSharp = sharp && isBitmapDrawable(sharp) ? sharp : null;
  const liveHeld = held && isBitmapDrawable(held) ? held : null;
  const baseCached = base > 0 ? job.document.cachedPageImage(page, null, base) : null;
  const liveBase = baseCached && isBitmapDrawable(baseCached) ? baseCached : null;
  const own = liveSharp ?? liveHeld ?? liveBase ?? cachedAnyScale(job.document, page);
  if (own) {
    rememberPageBitmap(job.document, page, own);
    if (slotFallback) slotFallback.current = own;
    return own;
  }
  const previous = slotFallback?.current ?? null;
  return previous && isBitmapDrawable(previous) ? previous : null;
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
  }, [job, key, scale, delayMs]);
}
