import React, { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { App } from 'obsidian';
import { LabelTooltip, TooltipProvider } from '../../primitives/tooltip';
import type { StatblockImportCandidate, StatblockImportStatus } from '../../../../services/statblockImportCandidates';
import type { VaultImageThumbnails } from '../vault-images/vaultImageThumbnails';
import { formatList, t } from '../../../../i18n';
import { StatblockPortrait } from './StatblockPortrait';
import { useScrollMotion } from '../hooks/useScrollMotion';

/** A row's height until measured: the 48px portrait, its padding and the border between rows. */
const DEFAULT_ROW_HEIGHT = 73;
const OVERSCAN_ROWS = 2;
/** Kept across mounts so reopening the list starts with the vault's measured row height. */
let measuredRowHeight = DEFAULT_ROW_HEIGHT;

const statusLabels: Record<StatblockImportStatus, string> = {
  ready: t('sbImport.status.ready'), imported: t('sbImport.status.imported'), 'missing-image': t('sbImport.status.missingImage'), 'remote-image': t('sbImport.status.remoteImage'), conflict: t('sbImport.status.conflict'),
};

interface StatblockRowProps {
  app: App;
  row: StatblockImportCandidate;
  index: number;
  y: number;
  rank: number;
  paused: boolean;
  checked: boolean;
  isQueued: boolean;
  disabled: boolean;
  thumbnails: VaultImageThumbnails;
  onToggle: (path: string) => void;
}

const StatblockRow = memo(function StatblockRow({
  app, row, index, y, rank, paused, checked, isQueued, disabled, thumbnails, onToggle,
}: StatblockRowProps): React.JSX.Element {
  const hasOtherCollections = row.status === 'ready' && Boolean(row.otherCollections?.length);
  const statusText = isQueued
    ? t('sbImport.added')
    : hasOtherCollections
      ? t('sbImport.inCollection', { collections: formatList(row.otherCollections!) })
      : statusLabels[row.status];
  const statusClass = hasOtherCollections && !isQueued
    ? 'atlas-statblock-import__status'
    : `atlas-statblock-import__status atlas-statblock-import__status--${row.status}`;
  const status = <span className={statusClass}>{statusText}</span>;
  const showTooltip = row.status !== 'ready' || (hasOtherCollections && !isQueued);

  return (
    <div
      data-index={index}
      className="atlas-statblock-import__row"
      style={{ transform: `translateY(${y}px)` }}
    >
      <input
        type="checkbox"
        aria-label={`Select ${row.name}`}
        checked={checked}
        disabled={disabled || row.status !== 'ready' || isQueued}
        onChange={() => onToggle(row.path)}
      />
      <span className="atlas-statblock-import__portrait">
        <StatblockPortrait
          app={app}
          imagePath={row.imagePath}
          imported={row.status === 'imported'}
          rank={rank}
          paused={paused}
          thumbnails={thumbnails}
        />
      </span>
      <span className="atlas-statblock-import__identity"><strong>{row.name}</strong><span>{row.path}</span></span>
      {showTooltip ? <LabelTooltip label={row.detail} describe>{status}</LabelTooltip> : status}
    </div>
  );
});

interface StatblockListProps {
  app: App;
  rows: readonly StatblockImportCandidate[];
  selected: ReadonlySet<string>;
  /** Notes already added to the import. */
  queued: ReadonlySet<string>;
  disabled: boolean;
  /** The element that scrolls the list, passed as state since an ancestor's ref is set only after this list's layout effects. */
  scrollElement: HTMLElement | null;
  thumbnails: VaultImageThumbnails;
  onToggle: (path: string) => void;
}

/**
 * The statblock notes found by a scan. Only the rows in and around the view are
 * mounted, so a bestiary of thousands of creatures loads just the portraits
 * that are on screen.
 */
export function StatblockList({ app, rows, selected, queued, disabled, scrollElement, thumbnails, onToggle }: StatblockListProps): React.JSX.Element {
  const listRef = useRef<HTMLDivElement>(null);
  const [rowHeight, setRowHeight] = useState(measuredRowHeight);
  const { fastScrolling } = useScrollMotion(scrollElement);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollElement,
    estimateSize: () => rowHeight,
    overscan: OVERSCAN_ROWS,
    scrollMargin: listRef.current?.offsetTop ?? 0,
    ...(scrollElement && { initialRect: { width: scrollElement.clientWidth, height: scrollElement.clientHeight } }),
    useFlushSync: false,
  });

  useEffect(() => { virtualizer.measure(); }, [rowHeight, virtualizer]);

  const items = virtualizer.getVirtualItems();
  const scrollMargin = virtualizer.options.scrollMargin;
  const viewTop = (virtualizer.scrollOffset ?? 0) - scrollMargin;
  const viewHeight = scrollElement?.clientHeight ?? 0;
  const visibleFirst = Math.max(0, Math.floor(viewTop / rowHeight));
  const visibleLast = viewHeight > 0 ? Math.min(rows.length - 1, Math.ceil((viewTop + viewHeight) / rowHeight) - 1) : rows.length - 1;

  // Every row is one line of the same parts, so one of them tells the height of all, again when the list's width or text size changes.
  const hasMounted = items.length > 0;
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list || !hasMounted) return undefined;
    const measure = (): void => {
      const measured = list.querySelector<HTMLElement>('.atlas-statblock-import__row')?.offsetHeight ?? 0;
      if (!measured || measured === scrollElement?.clientHeight) return;
      measuredRowHeight = measured;
      setRowHeight(measured);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
  }, [hasMounted, scrollElement]);

  return (
    <TooltipProvider delayDuration={300}>
      <div ref={listRef} className="atlas-statblock-import__list" aria-label={t('sbImport.list')} style={{ height: virtualizer.getTotalSize() }}>
        {items.map(({ index }) => {
          const row = rows[index]!;
          return (
            <StatblockRow
              key={row.path}
              app={app}
              row={row}
              index={index}
              y={index * rowHeight}
              rank={Math.max(0, visibleFirst - index, index - visibleLast)}
              paused={fastScrolling}
              checked={selected.has(row.path)}
              isQueued={queued.has(row.path)}
              disabled={disabled}
              thumbnails={thumbnails}
              onToggle={onToggle}
            />
          );
        })}
      </div>
    </TooltipProvider>
  );
}
