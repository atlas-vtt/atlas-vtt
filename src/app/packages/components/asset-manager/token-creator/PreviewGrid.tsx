import React, { useLayoutEffect, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { cn } from '../../../../../utils/cn';
import { Skeleton, SkeletonGroup, skeletonTextWidth } from '../../primitives/Skeleton';
import { useGridMetrics } from '../components/useGridMetrics';
import { TokenPreviewCard } from './TokenPreviewCard';
import { useOverflowStage, useStagedRow } from './useOverflowStage';
import type { CreatorMode, TokenPreview, TokenPreviewPatch } from './types';
import { t } from '../../../../i18n';

/** The narrowest a preview card gets. */
const CARD_MIN_WIDTH = 196;
/** A token card's height until its row has been measured. */
const ROW_ESTIMATE = 340;
const OVERSCAN_ROWS = 2;

interface PreviewGridProps {
  previews: readonly TokenPreview[];
  mode: CreatorMode;
  /** The element that scrolls the grid. Passed as state, since a ref of an ancestor is set only after this grid's layout effects. */
  scrollElement: HTMLElement | null;
  onChange: (id: string, patch: TokenPreviewPatch) => void;
  onToggleSelected: (id: string) => void;
  /** Left out, the cards cannot be taken out. */
  onRemove?: ((id: string) => void) | undefined;
  /** The one card there is makes its own room for its overflow area (`_edit.scss`); else a card grows out of the grid for it. */
  alone?: boolean;
}

/**
 * The token creator's previews. Only the rows in and around the view are
 * mounted, so an import of thousands of images stays as quick to show and to
 * scroll as one of a few. Cards of newly added previews animate in; cards
 * scrolled into view show as they are.
 */
export function PreviewGrid({ previews, mode, scrollElement, onChange, onToggleSelected, onRemove, alone = false }: PreviewGridProps): React.JSX.Element {
  const gridRef = useRef<HTMLDivElement>(null);
  const { columns, gap } = useGridMetrics(gridRef, CARD_MIN_WIDTH);
  const { stage, setOpen } = useOverflowStage(gridRef, previews, !alone);
  const staged = useStagedRow(alone ? null : stage, previews, columns);
  const virtualizer = useVirtualizer({
    count: Math.ceil(previews.length / columns),
    rangeExtractor: staged.rangeExtractor,
    getItemKey: staged.getItemKey,
    getScrollElement: () => scrollElement,
    estimateSize: () => ROW_ESTIMATE,
    overscan: OVERSCAN_ROWS,
    gap,
    scrollMargin: gridRef.current?.offsetTop ?? 0,
  });

  // Where the window's size moved the staged card's row, the view follows it, so the card goes back to a place in view.
  const lifted = useRef<{ id: string; row: number } | null>(null);
  useLayoutEffect(() => {
    const now = stage && !stage.leaving && staged.row !== null ? { id: stage.id, row: staged.row } : null;
    if (now && lifted.current?.id === now.id && lifted.current.row !== now.row) virtualizer.scrollToIndex(now.row, { align: 'start' });
    lifted.current = now;
  }, [stage, staged.row, virtualizer]);

  const rows = virtualizer.getVirtualItems();
  // Each card's entrance is decided when it first mounts, so its props stay the same afterwards.
  // Previews count as listed once the grid shows rows: before that there is nothing to scroll to.
  const listed = useRef<ReadonlySet<string>>(new Set());
  const entrances = useRef(new Map<string, number | null>());
  const showsRows = rows.length > 0;
  useLayoutEffect(() => {
    if (!showsRows) return;
    listed.current = new Set(previews.map((preview) => preview.id));
    for (const id of entrances.current.keys()) if (!listed.current.has(id)) entrances.current.delete(id);
  }, [previews, showsRows]);
  let entering = 0;
  const enterIndexOf = (id: string): number | null => {
    let enterIndex = entrances.current.get(id);
    if (enterIndex === undefined) {
      enterIndex = listed.current.has(id) ? null : entering++;
      entrances.current.set(id, enterIndex);
    }
    return enterIndex;
  };

  return (
    <div
      ref={gridRef}
      className={cn('atlas-token-creator__grid', !alone && stage && !stage.leaving && 'atlas-token-creator__grid--staged')}
      style={{ '--atlas-grid-columns': columns, height: virtualizer.getTotalSize() } as React.CSSProperties}
    >
      {rows.map((row) => (
        <div
          key={row.key}
          ref={virtualizer.measureElement}
          data-index={row.index}
          data-row={row.key}
          className="atlas-token-creator__grid-row"
          style={{ transform: `translateY(${row.start - virtualizer.options.scrollMargin}px)`, '--atlas-stage-top': `${(virtualizer.scrollOffset ?? 0) - row.start}px` } as React.CSSProperties}
        >
          {previews.slice(row.index * columns, (row.index + 1) * columns).map((preview) => {
            const own = stage?.id === preview.id ? stage : null;
            return (
              <div key={preview.id} className="atlas-token-creator__cell" data-card={preview.id} style={own && !alone ? { height: own.height } : undefined}>
                <TokenPreviewCard
                  preview={preview}
                  mode={mode}
                  enterIndex={enterIndexOf(preview.id)}
                  onChange={onChange}
                  onToggleSelected={onToggleSelected}
                  onRemove={onRemove}
                  stage={own && (own.leaving ? 'leaving' : 'open')}
                  lifted={!alone}
                  onHandles={setOpen}
                />
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** A placeholder of a preview card, row by row as tall as the fields of the card that replaces it. */
function CardSkeleton({ mode, index }: { mode: CreatorMode; index: number }): React.JSX.Element {
  return (
    <div className={cn('atlas-token-card', `atlas-token-card--${mode}`, 'atlas-token-card--settled')}>
      <div className="atlas-token-card__art"><Skeleton className="atlas-token-card__pending" /></div>
      <div className="atlas-token-card__field-skeleton"><Skeleton shape="text" width={skeletonTextWidth(index, 60)} /></div>
      {mode === 'token' && <>
        <Skeleton className="atlas-token-card__field-skeleton" />
        <div className="atlas-token-card__zoom">
          <Skeleton className="atlas-token-card__zoom-skeleton" />
          {/* The card's zoom row is as tall as its percent button, whose height the host's rules for buttons set. */}
          <button type="button" className="atlas-token-card__zoom-value" tabIndex={-1} aria-hidden="true" inert />
        </div>
      </>}
    </div>
  );
}

/** The grid while which previews it lists is not known yet: placeholders that fill `pane` from where they start, at least a row. */
export function PreviewGridSkeleton({ mode, pane }: { mode: CreatorMode; pane: HTMLElement | null }): React.JSX.Element {
  const gridRef = useRef<HTMLDivElement>(null);
  const { columns, gap, cardWidth } = useGridMetrics(gridRef, CARD_MIN_WIDTH);
  // One row to begin with: its card is measured, and the rows that fill the pane follow before the first paint.
  const [rows, setRows] = useState(1);

  useLayoutEffect(() => {
    const grid = gridRef.current;
    const card = grid?.querySelector('.atlas-token-card');
    if (!pane || !grid || !card) return;
    const room = pane.getBoundingClientRect().bottom - grid.getBoundingClientRect().top;
    setRows(Math.max(1, Math.ceil(room / (card.getBoundingClientRect().height + gap))));
  }, [pane, mode, cardWidth, gap]);

  return (
    <SkeletonGroup
      ref={gridRef}
      label={t(`creator.${mode}.loading`)}
      className="atlas-token-creator__grid atlas-token-creator__grid-skeleton"
      style={{ '--atlas-grid-columns': columns } as React.CSSProperties}
    >
      {Array.from({ length: rows * columns }, (_, index) => <CardSkeleton key={index} mode={mode} index={index} />)}
    </SkeletonGroup>
  );
}
