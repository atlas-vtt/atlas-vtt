import React, { memo, useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { AnyAsset } from '../types';
import { cellVariants, enterTransition, hiddenCell, moveTransition, shownCell } from './gridMotion';
import { bookCellStyle } from './BookCover';

export const CELL_CLASS = 'atlas-asset-grid-cell';

/** The key a card's cell keeps: its own id, or that of the card whose place it took (`Asset.cellKey`). */
export function cellKeyOf(asset: AnyAsset): string {
  return asset.cellKey ?? asset.id;
}

/** What the grid tells a card about its place: the one tab stop, and where it stands in the whole list. */
export interface CardSlot {
  tabbable: boolean;
  /** 1-based. */
  position: number;
  setSize: number;
}

/** A card the grid mounts, with its cell. */
export interface PlacedAsset {
  asset: AnyAsset;
  column: number;
  row: number;
  /** The row's top within the grid. */
  y: number;
}

interface GridCellsProps {
  placed: readonly PlacedAsset[];
  renderCard: (asset: AnyAsset, slot: CardSlot) => React.ReactNode;
  tabbableId: string | null;
  setSize: number;
  columns: number;
  cardWidth: number;
  pitchX: number;
  /** The list itself changed (filter, sort, new assets), not only the rows in view: new cards fade in, the rest glide. */
  listChanged: boolean;
  /** The cell keys of the cards that were on screen before this list, which do not fade in again. */
  shownIds: React.RefObject<ReadonlySet<string>>;
  /** The first row in view, from which new cards are staggered. */
  firstVisibleRow: number;
  still: boolean;
}

/**
 * The mounted cards of the virtual grid. Memoised, so a render of the grid that only follows the scroll position
 * (the virtualizer's, between the renders that mount new rows) passes the cards by.
 */
export const GridCells = memo(function GridCells({
  placed, renderCard, tabbableId, setSize, columns, cardWidth, pitchX, listChanged, shownIds, firstVisibleRow, still,
}: GridCellsProps): React.JSX.Element {
  // Where each cell stood as last drawn: a card that stays and moves makes room for those that enter.
  const drawnAt = useRef(new Map<string, string>());
  const placeOf = ({ column, y }: PlacedAsset): string => `${column * pitchX},${y}`;
  const makingRoom = listChanged && placed.some((cell) => {
    const was = drawnAt.current.get(cellKeyOf(cell.asset));
    return was !== undefined && was !== placeOf(cell);
  });
  useEffect(() => {
    drawnAt.current = new Map(placed.map((cell) => [cellKeyOf(cell.asset), placeOf(cell)]));
  });
  return (
    // Without `presenceAffectsLayout` a render tells only the cards that leave, not the subtree of every card.
    <AnimatePresence custom={listChanged} presenceAffectsLayout={false}>
      {placed.map(({ asset, column, row, y }) => {
        const slot: CardSlot = { tabbable: asset.id === tabbableId, position: row * columns + column + 1, setSize };
        const x = column * pitchX;
        const cell = cellKeyOf(asset);
        const entering = listChanged && !shownIds.current.has(cell);
        return (
          <motion.div
            key={cell}
            className={CELL_CLASS}
            style={asset.type === 'books' ? { width: cardWidth, ...bookCellStyle(asset) } : { width: cardWidth }}
            initial={entering ? hiddenCell(x, y, still) : false}
            animate={shownCell(x, y)}
            variants={cellVariants(x, y, still)}
            exit="exit"
            transition={entering ? enterTransition(row - firstVisibleRow + column, still, makingRoom) : moveTransition(listChanged, still)}
          >
            {renderCard(asset, slot)}
          </motion.div>
        );
      })}
    </AnimatePresence>
  );
});
