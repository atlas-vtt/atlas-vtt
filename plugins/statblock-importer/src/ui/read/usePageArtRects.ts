import { useEffect, useState } from 'react';
import type { PdfDocument } from '../../book/pdfDocument';
import type { Rect } from '../../geometry/rect';
import { artRegions } from '../../read/pageTone';
import { useRenderRevision } from './useScanRender';

const NO_RECTS: readonly Rect[] = [];

/** Cached non-background illustration boxes per `(document, revision:page)`. */
const cache = new WeakMap<object, Map<string, readonly Rect[]>>();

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

/**
 * Returns non-background raster illustration boxes for `page` when `enabled` (dark tone), cached per document and
 * render revision so toggling PDF layers refreshes detected artwork. Makes no worker calls when disabled.
 */
export function usePageArtRects(
  document: Pick<PdfDocument, 'imageDraws' | 'pageSize' | 'renderRevision' | 'subscribeRenders'>,
  page: number,
  enabled: boolean,
): readonly Rect[] {
  const revision = useRenderRevision(document);
  const key = `${revision}:${page}`;
  const cached = enabled ? cachedFor(document, key) : NO_RECTS;
  const [loaded, setLoaded] = useState<{ readonly key: string; readonly rects: readonly Rect[] } | null>(null);

  useEffect(() => {
    if (!enabled || cached !== undefined || !document.imageDraws) return undefined;
    let live = true;
    document.imageDraws(page).then(
      (draws) => artRegions(draws, document.pageSize(page)),
      () => NO_RECTS,
    ).then((rects) => {
      storeFor(document, key, rects);
      if (live) setLoaded({ key, rects });
    }, () => undefined);
    return () => {
      live = false;
    };
  }, [document, page, enabled, key, cached]);

  if (!enabled) return NO_RECTS;
  return cached ?? (loaded?.key === key ? loaded.rects : NO_RECTS);
}
