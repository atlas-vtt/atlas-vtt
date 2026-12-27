import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

/** The gap between two chips, and about what the "…" takes before it was ever there to be measured. */
const GAP_PX = 4;
const MORE_PX = 48;

/** A chip's width, also while it is hidden: it shows for the measure alone, and is as it was before anything is drawn. */
function widthOf(chip: HTMLElement | undefined): number {
  if (chip === undefined) return 0;
  const { hidden } = chip;
  chip.hidden = false;
  const width = chip.offsetWidth;
  chip.hidden = hidden;
  return width;
}

/**
 * How many chips of a row fit its width, the rest going behind "…" (`more`). `ids` names them in order, `chips` holds
 * their elements, and `says` is all that makes one of them wide. Where nothing can be measured all of them stand, as
 * they do where the row scrolls.
 */
export function useStripFit(row: RefObject<HTMLElement | null>, chips: RefObject<Map<string, HTMLElement>>, ids: readonly string[], more: string, says: string, scrolls: boolean): number {
  const [visible, setVisible] = useState(ids.length);
  const latest = useRef(ids);
  latest.current = ids;
  useLayoutEffect(() => {
    const element = row.current;
    if (element === null || scrolls) return undefined;
    const measure = (): void => {
      const room = element.clientWidth;
      const widths = latest.current.map((id) => widthOf(chips.current.get(id)));
      const upTo = (count: number): number => widths.slice(0, count).reduce((sum, width) => sum + width + GAP_PX, -GAP_PX);
      let fits = widths.length;
      if (room > 0 && upTo(fits) > room) {
        const rest = GAP_PX + (widthOf(chips.current.get(more)) || MORE_PX);
        while (fits > 1 && upTo(fits) + rest > room) fits--;
      }
      setVisible(fits);
    };
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(element);
    return () => resized.disconnect();
    // Measured again once "…" is there, or says another name.
  }, [row, chips, more, says, scrolls, visible]);
  return scrolls ? ids.length : visible;
}
