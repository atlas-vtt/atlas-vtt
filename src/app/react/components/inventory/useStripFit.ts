import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

/** The gap between two chips, and about what the "…" takes that stands for the rest. */
const GAP_PX = 4;
const MORE_PX = 48;

/**
 * How many chips of a row fit its width, the rest going behind "…"; `chips` holds each chip's element by its id.
 * A chip is measured while it shows and its width kept, since a hidden one measures nothing. Where nothing can be
 * measured all of them stand, as they do where the row scrolls (`scrolls`).
 */
export function useStripFit(row: RefObject<HTMLElement | null>, chips: RefObject<Map<string, HTMLElement>>, options: readonly { readonly id: string; readonly text: string }[], scrolls: boolean): number {
  const widths = useRef(new Map<string, number>());
  const [visible, setVisible] = useState(options.length);
  const all = useRef(options);
  all.current = options;
  const signature = JSON.stringify(options);
  useLayoutEffect(() => {
    const element = row.current;
    if (element === null || scrolls) return undefined;
    const measure = (): void => {
      for (const [id, chip] of chips.current) if (chip.offsetWidth > 0) widths.current.set(id, chip.offsetWidth);
      const taken = all.current.map(({ id }) => (widths.current.get(id) ?? 0) + GAP_PX);
      const upTo = (count: number): number => taken.slice(0, count).reduce((sum, width) => sum + width, -GAP_PX);
      let fits = taken.length;
      if (element.clientWidth > 0 && upTo(fits) > element.clientWidth) while (fits > 1 && upTo(fits) + GAP_PX + MORE_PX > element.clientWidth) fits--;
      setVisible(fits);
    };
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(element);
    return () => resized.disconnect();
  }, [row, chips, signature, scrolls]);
  return scrolls ? options.length : visible;
}
