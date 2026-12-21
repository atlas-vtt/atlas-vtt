import { useEffect, useState } from 'react';
import type { PdfDocument } from '../../book/pdfDocument';
import type { Rect } from '../../geometry/rect';
import { artRegions } from '../../read/pageTone';
import { useRenderRevision } from './useScanRender';

const NO_RECTS: readonly Rect[] = [];

/** Cached non-background illustration boxes per `(document, revision:page)`. */
const cache = new WeakMap<object, Map<string, readonly Rect[]>>();
const inFlight = new WeakMap<object, Map<string, Promise<void>>>();

function cachedFor(document: object, key: string): readonly Rect[] | undefined {
  return cache.get(document)?.get(key);
}

function storeFor(document: object, key: string, rects: readonly Rect[]): void {
  let entries = cache.get(document);
  if (!entries) {
    entries = new Map();
    cache.set(document, entries);
  }
  entries.set(key, rects);
}

/** Whether `page` already has cached art boxes for the document's current render revision. */
export function hasCachedPageArtRects(
  document: Pick<PdfDocument, 'renderRevision'>,
  page: number,
): boolean {
  const revision = document.renderRevision?.() ?? 0;
  return cachedFor(document, `${revision}:${page}`) !== undefined;
}

/** Synchronously reads cached art boxes for `page` at the document's current render revision (empty if not yet loaded). */
export function cachedPageArtRects(
  document: Pick<PdfDocument, 'renderRevision'>,
  page: number,
): readonly Rect[] {
  const revision = document.renderRevision?.() ?? 0;
  return cachedFor(document, `${revision}:${page}`) ?? NO_RECTS;
}

/** Pre-warms cached art boxes for adjacent pages when dark mode is active so turning leaf backs preserve artwork too. */
export function warmPageArtRects(
  document: Pick<PdfDocument, 'imageDraws' | 'pageSize' | 'renderRevision'>,
  pages: readonly number[],
  onDone?: () => void,
): void {
  if (!document.imageDraws || pages.length === 0) return;
  const revision = document.renderRevision?.() ?? 0;
  let pending = inFlight.get(document);
  if (!pending) {
    pending = new Map();
    inFlight.set(document, pending);
  }
  const waits: Promise<void>[] = [];
  for (const page of pages) {
    const key = `${revision}:${page}`;
    if (cachedFor(document, key) !== undefined) continue;
    const existing = pending.get(key);
    if (existing) {
      if (onDone) waits.push(existing);
      continue;
    }
    const task = document.imageDraws(page).then(
      (draws) => artRegions(draws, document.pageSize(page)),
      () => NO_RECTS,
    ).then((rects) => {
      storeFor(document, key, rects);
      pending?.delete(key);
    }, () => {
      pending?.delete(key);
    });
    pending.set(key, task);
    if (onDone) waits.push(task);
  }
  if (onDone && waits.length > 0) void Promise.all(waits).then(() => onDone());
}

/**
 * Returns non-background raster illustration boxes for `page` when `enabled` (dark tone), cached per document and
 * render revision so toggling PDF layers refreshes detected artwork. Makes no worker calls when disabled.
 */
export function usePageArtRects(
  document: Pick<PdfDocument, 'imageDraws' | 'pageSize' | 'renderRevision' | 'subscribeRenders'>,
  page: number,
  enabled: boolean,
  delayMs = 0,
): readonly Rect[] {
  const revision = useRenderRevision(document);
  const key = `${revision}:${page}`;
  const cached = enabled ? cachedFor(document, key) : NO_RECTS;
  const [loaded, setLoaded] = useState<{ readonly key: string; readonly rects: readonly Rect[] } | null>(null);

  useEffect(() => {
    if (!enabled || cached !== undefined || !document.imageDraws) return undefined;
    let live = true;
    let timer: number | null = null;
    const load = (): void => {
      document.imageDraws?.(page).then(
        (draws) => artRegions(draws, document.pageSize(page)),
        () => NO_RECTS,
      ).then((rects) => {
        storeFor(document, key, rects);
        if (live) setLoaded({ key, rects });
      }, () => undefined);
    };
    if (delayMs > 0) timer = window.setTimeout(load, delayMs);
    else load();
    return () => {
      live = false;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [document, page, enabled, key, cached, delayMs]);

  if (!enabled) return NO_RECTS;
  return cached ?? (loaded?.key === key ? loaded.rects : NO_RECTS);
}
