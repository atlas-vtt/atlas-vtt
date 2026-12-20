import { useEffect, useLayoutEffect, useMemo } from 'react';
import type { PageLayout } from '../../read/spreads';
import { largestPage, spreadShape } from '../read/spreadShape';
import { useBookCrop } from '../read/useBookCrop';
import { usePanel } from './PanelContext';

/**
 * Book only keeps the book's panel in the shape of its pages, one page or two and the spine, while it is `on`: the
 * panel takes it as it floats (`PanelHandle.setShape`) and gives the box it had back as the book leaves it.
 */
export function useBookOnlyShape(on: boolean, layout: PageLayout): void {
  const { session, setShape } = usePanel();
  const { document } = session;
  const pageCount = document.info.pageCount;
  const crop = useBookCrop(session);
  const largest = useMemo(() => largestPage(document, pageCount, crop), [document, pageCount, crop]);
  const shape = useMemo(() => (on ? spreadShape(largest, layout) : null), [on, largest, layout]);
  useLayoutEffect(() => setShape(shape), [setShape, shape]);
  useEffect(() => () => setShape(null), [setShape]);
}
