import { useCallback, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { defaultRangeExtractor, type Range } from '@tanstack/react-virtual';
import { prefersReducedMotion } from '../../../../utils/motion';
import type { TokenPreview } from './types';

/** The one card whose overflow area is being set. */
export interface OverflowStage {
  readonly id: string;
  /** The handles are away and the card goes back to its place. */
  readonly leaving: boolean;
  /** Its place in the grid stays as tall as the card was. */
  readonly height: number;
  /** The key of the grid row it was lifted from (`rowKey`); undefined where that was not found. */
  readonly row: string | undefined;
}

const MOTION = { duration: 280, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' } as const;

const cardIn = (grid: HTMLElement | null, id: string): { cell: HTMLElement; card: HTMLElement } | null => {
  const cell = [...(grid?.querySelectorAll<HTMLElement>('[data-card]') ?? [])].find((each) => each.dataset.card === id);
  const card = cell?.firstElementChild;
  return cell && card?.instanceOf(HTMLElement) ? { cell, card } : null;
};

/**
 * Setting the overflow area is fine work on one token: with `lifts` its card grows out of the grid until it fills the
 * pane (`_stage.scss`), and back into its place once the handles are away. It is the same card all along.
 */
export function useOverflowStage(grid: RefObject<HTMLElement | null>, previews: readonly TokenPreview[], lifts: boolean): { stage: OverflowStage | null; setOpen: (id: string, open: boolean) => void } {
  const [asked, setAsked] = useState<OverflowStage | null>(null);
  // A card taken out meanwhile leaves nothing on the stage.
  const stage = asked && previews.some(({ id }) => id === asked.id) ? asked : null;
  const from = useRef<DOMRect | null>(null);

  const setOpen = useCallback((id: string, open: boolean): void => {
    const found = cardIn(grid.current, id);
    // Where it is now, also in the middle of its way.
    from.current = found?.card.getBoundingClientRect() ?? null;
    const height = found?.cell.offsetHeight ?? 0;
    const row = found?.cell.parentElement?.dataset.row;
    setAsked((now) => {
      if (open) return { id, leaving: false, height, row };
      if (now?.id !== id) return now;
      return lifts ? { ...now, leaving: true } : null;
    });
  }, [grid, lifts]);

  const [id, leaving] = [stage?.id, stage?.leaving ?? false];
  useLayoutEffect(() => {
    const found = id !== undefined && lifts ? cardIn(grid.current, id) : null;
    if (!found) return undefined;
    const { cell, card } = found;
    const home = cell.getBoundingClientRect();
    const large = card.getBoundingClientRect();
    const down = (): void => setAsked((now) => (now?.leaving && now.id === id ? null : now));
    if (typeof card.animate !== 'function' || prefersReducedMotion(card)) {
      if (leaving) down();
      return undefined;
    }
    const at = (box: DOMRect): Keyframe => ({
      width: `${box.width}px`,
      translate: `${box.x + box.width / 2 - large.x - large.width / 2}px ${box.y + box.height / 2 - large.y - large.height / 2}px`,
    });
    const motion = card.animate([at(from.current ?? home), at(leaving ? home : large)], MOTION);
    motion.onfinish = leaving ? down : () => motion.cancel();
    return () => motion.cancel();
  }, [grid, id, leaving, lifts]);

  return { stage, setOpen };
}

/** A grid row's key: rows are new where the columns change, so no row takes the measured height of another. */
const rowKey = (columns: number, index: number): string => `${columns}:${index}`;

/**
 * The rows of the virtualised grid (`PreviewGrid`) while a card is on the stage: its row, wherever a change of the
 * columns moves it, stays mounted and keeps the key it had when the card was lifted, so the card is never mounted anew
 * and stays in view.
 */
export function useStagedRow(stage: OverflowStage | null, previews: readonly TokenPreview[], columns: number): { row: number | null; rangeExtractor: (range: Range) => number[]; getItemKey: (index: number) => string } {
  const at = stage ? previews.findIndex(({ id }) => id === stage.id) : -1;
  const row = at < 0 ? null : Math.floor(at / columns);
  const home = stage?.row;
  return useMemo(() => ({
    row,
    rangeExtractor: (range: Range): number[] => {
      const rows = defaultRangeExtractor(range);
      return row === null || rows.includes(row) ? rows : [...rows, row].sort((a, b) => a - b);
    },
    getItemKey: (index: number): string => {
      if (index === row && home !== undefined) return home;
      const key = rowKey(columns, index);
      // A card taken out before it moves the staged one a row up, and another row to where it was.
      return key === home ? `${key}+` : key;
    },
  }), [row, home, columns]);
}
