import { useLayoutEffect, useState, type RefObject } from 'react';

/** Whether the text of `text` is cut at its end (`atlas-truncate`), followed as its box changes size. */
export function useTextCut(text: RefObject<HTMLElement | null>, content: string | null): boolean {
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const element = text.current;
    if (!element) {
      setCut(false);
      return undefined;
    }
    const measure = (): void => setCut(element.scrollWidth > element.clientWidth);
    measure();
    const win = element.ownerDocument.defaultView;
    if (!win || typeof win.ResizeObserver !== 'function') return undefined;
    const watch = new win.ResizeObserver(measure);
    watch.observe(element);
    return () => watch.disconnect();
  }, [text, content]);
  return cut;
}
