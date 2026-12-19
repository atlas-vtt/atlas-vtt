import { useLayoutEffect, useState, type RefObject } from 'react';
import type { PanelMode } from '../../panels/panelPlace';

export interface PanelLayout {
  /** `null` outside a panel. */
  readonly mode: PanelMode | null;
  /** Too narrow for the Read tab's side panel beside the pages, floating or full. */
  readonly compact: boolean;
  /** A floating panel too narrow for two pages side by side. */
  readonly narrow: boolean;
}

/** Below this width a floating panel shows one page at a time, and the side panel lies over the pages. */
export const NARROW_PX = 900;

/** The panel the book stands in, as its frame marks its host (`data-atlas-panel`), followed as it is moved, resized or switched. */
export function usePanelLayout(root: RefObject<HTMLElement | null>): PanelLayout {
  const [layout, setLayout] = useState<PanelLayout>({ mode: null, compact: false, narrow: false });
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return undefined;
    const host = element.closest('[data-atlas-panel]');
    const read = (): void => {
      const value = host?.getAttribute('data-atlas-panel');
      const mode = value === 'floating' || value === 'full' ? value : null;
      const compact = element.clientWidth > 0 && element.clientWidth < NARROW_PX;
      const narrow = mode === 'floating' && compact;
      setLayout((previous) => (previous.mode === mode && previous.compact === compact && previous.narrow === narrow ? previous : { mode, compact, narrow }));
    };
    read();
    const view = element.ownerDocument.defaultView;
    const resized = view && 'ResizeObserver' in view ? new view.ResizeObserver(read) : null;
    resized?.observe(element);
    const switched = host && view ? new view.MutationObserver(read) : null;
    if (host) switched?.observe(host, { attributes: true, attributeFilter: ['data-atlas-panel'] });
    return () => {
      resized?.disconnect();
      switched?.disconnect();
    };
  }, [root]);
  return layout;
}
