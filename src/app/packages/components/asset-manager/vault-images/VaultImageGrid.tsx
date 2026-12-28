import './vault-images.scss';
import React, { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { TFile } from 'obsidian';
import { ImageOff } from 'lucide-react';
import { RevealImage } from '../../primitives/RevealImage';
import { Skeleton } from '../../primitives/Skeleton';
import { useGridMetrics } from '../components/useGridMetrics';
import { useScrollMotion } from './useScrollMotion';
import type { VaultImageThumbnails } from './vaultImageThumbnails';
import { t } from '../../../../i18n';

/** Name row, paddings and inner gap below the square artwork, until a row has been measured. */
const CARD_EXTRA_HEIGHT = 44;
/** Four rows ahead (~530ms at 1500px/s) lets slow scrolling decode and fade cards before they enter view. */
const OVERSCAN_ROWS = 4;

/** Last measured card chrome height below the square art, so reopen lays out rows without shifting. */
let rememberedExtraHeight = CARD_EXTRA_HEIGHT;

function fileVersionKey(file: TFile): string {
  return `${file.path}|${file.stat.mtime}|${file.stat.size}`;
}

/** A card's thumbnail, showing cached art immediately and cancelling unmounted work. */
const Thumbnail = memo(function Thumbnail({
  file, thumbnails, rank, paused,
}: {
  file: TFile; thumbnails: VaultImageThumbnails; rank: number; paused: boolean;
}): React.JSX.Element {
  const key = fileVersionKey(file);
  const cached = thumbnails.peek?.(file);
  const [loaded, setLoaded] = useState<{ key: string; url: string | null | undefined }>({ key, url: cached });
  const rankRef = useRef(rank);
  rankRef.current = rank;
  const resolved = cached !== undefined ? cached : loaded.key === key ? loaded.url : undefined;

  useEffect(() => {
    if (resolved !== undefined || paused) return;
    const abort = new AbortController();
    void thumbnails.load(file, abort.signal, { rank: rankRef.current }).then((made) => {
      if (!abort.signal.aborted) setLoaded({ key, url: made });
    });
    return () => abort.abort();
  }, [file, key, thumbnails, resolved, paused]);

  useEffect(() => {
    thumbnails.reprioritize?.(file, rank);
  }, [file, thumbnails, rank]);

  if (resolved === undefined) return <Skeleton className="atlas-asset-card-art-skeleton" live />;
  return resolved
    ? <RevealImage src={resolved} alt="" className="atlas-vault-images__thumbnail" />
    : <div className="atlas-asset-placeholder-icon"><ImageOff /></div>;
});

/** Several images ticked to add (the creators), or one chosen at a click (the statblock's art). */
export type VaultImagePick =
  | {
    kind: 'many';
    selected: ReadonlySet<string>;
    /** Images already added to the creator. */
    queued: ReadonlySet<string>;
    onToggle: (path: string) => void;
  }
  | {
    kind: 'one';
    /** The image chosen now, shown selected. */
    chosen: string | null;
    onChoose: (file: TFile) => void;
  };

interface VaultImageGridProps {
  files: readonly TFile[];
  thumbnails: VaultImageThumbnails;
  pick: VaultImagePick;
  disabled: boolean;
  /** The element that scrolls the grid, passed as state since an ancestor's ref is set only after this grid's layout effects. */
  scrollElement: HTMLElement | null;
  /** The narrowest a card gets; the asset manager's by default. */
  minCardWidth?: number | undefined;
}

interface CardProps {
  file: TFile;
  thumbnails: VaultImageThumbnails;
  rank: number;
  paused: boolean;
  kind: VaultImagePick['kind'];
  isSelected: boolean;
  isQueued: boolean;
  disabled: boolean;
  onAction: (file: TFile) => void;
}

/** One image: a card with a checkbox to tick, or a button that chooses it. */
const VaultImageCard = memo(function VaultImageCard({
  file, thumbnails, rank, paused, kind, isSelected, isQueued, disabled, onAction,
}: CardProps): React.JSX.Element {
  const art = <Thumbnail file={file} thumbnails={thumbnails} rank={rank} paused={paused} />;
  const name = <span className="atlas-asset-card-name">{file.basename}</span>;
  if (kind === 'one') {
    return (
      <button
        type="button"
        className={`atlas-asset-card atlas-vault-images__card ${isSelected ? 'atlas-selected' : ''}`}
        aria-pressed={isSelected}
        // Never `disabled` while a choice is written: a disabled button drops the focus out of its panel.
        aria-disabled={disabled || undefined}
        onClick={() => { if (!disabled) onAction(file); }}
      >
        <div className="atlas-asset-card-thumb">{art}</div>
        {name}
      </button>
    );
  }
  return (
    <label className={`atlas-asset-card atlas-vault-images__card ${isSelected ? 'atlas-selected' : ''}`} data-queued={isQueued || undefined}>
      <div className="atlas-asset-card-thumb">
        {art}
        <div className="atlas-asset-card-checkbox">
          <input type="checkbox" aria-label={t('vaultImages.select', { name: file.basename })} checked={isSelected} disabled={disabled || isQueued} onChange={() => onAction(file)} />
        </div>
        {isQueued && <span className="atlas-vault-images__added">{t('vaultImages.added')}</span>}
      </div>
      {name}
    </label>
  );
});

/** Priority rank of a row: 0 in view, closer rows in the scroll direction next, rows behind last. */
function rowRank(start: number, size: number, viewTop: number, viewBottom: number, pitch: number, direction: 1 | -1): number {
  if (viewBottom <= viewTop || pitch <= 0) return 0;
  if (start + size > viewTop && start < viewBottom) return 0;
  if (start >= viewBottom) {
    const distance = Math.max(1, Math.ceil((start - viewBottom) / pitch));
    return direction > 0 ? distance : distance + OVERSCAN_ROWS;
  }
  const distance = Math.max(1, Math.ceil((viewTop - (start + size)) / pitch));
  return direction < 0 ? distance : distance + OVERSCAN_ROWS;
}

/**
 * The vault's images as cards in the asset manager's look. Only the rows in and
 * around the view are mounted, and in-view thumbnails are made ahead of overscan.
 */
export function VaultImageGrid({ files, thumbnails, pick, disabled, scrollElement, minCardWidth }: VaultImageGridProps): React.JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null);
  const { columns, gap, cardWidth } = useGridMetrics(containerRef, minCardWidth);
  const [extraHeight, setExtraHeight] = useState(rememberedExtraHeight);
  const { fastScrolling, direction } = useScrollMotion(scrollElement);
  const rowHeight = cardWidth + extraHeight;
  const rowPitch = rowHeight + gap;

  const pickRef = useRef(pick);
  pickRef.current = pick;
  const onActionRef = useRef((file: TFile): void => {
    const current = pickRef.current;
    if (current.kind === 'one') current.onChoose(file);
    else current.onToggle(file.path);
  });

  const virtualizer = useVirtualizer({
    count: Math.ceil(files.length / columns),
    getScrollElement: () => scrollElement,
    estimateSize: () => rowHeight,
    overscan: fastScrolling ? 0 : OVERSCAN_ROWS,
    gap,
    scrollMargin: containerRef.current?.offsetTop ?? 0,
    useFlushSync: false,
  });

  // Rows change height with the cards' width: drop the sizes computed for the previous height.
  useEffect(() => { virtualizer.measure(); }, [rowHeight, columns, virtualizer]);

  const rows = virtualizer.getVirtualItems();
  const hasRows = rows.length > 0;
  // Every card has one square well and one truncated name line: measure one mounted row instead of every row on scroll.
  useLayoutEffect(() => {
    const row = containerRef.current?.querySelector<HTMLElement>('.atlas-vault-images__row');
    if (!row?.offsetHeight || cardWidth <= 0) return;
    const measured = row.offsetHeight - cardWidth;
    if (measured > 0) {
      rememberedExtraHeight = measured;
      setExtraHeight((current) => (current === measured ? current : measured));
    }
  }, [cardWidth, hasRows]);

  const viewTop = virtualizer.scrollOffset ?? 0;
  const viewBottom = viewTop + (scrollElement?.clientHeight ?? 0);

  return (
    <div ref={containerRef} className="atlas-vault-images__grid" aria-label={t('vaultImages.list')} style={{ height: virtualizer.getTotalSize() }}>
      {rows.map(({ index, start, size }, slot) => {
        const rank = rowRank(start, size, viewTop, viewBottom, rowPitch, direction);
        return (
          <div
            key={fastScrolling ? `fast-${slot}` : index}
            data-index={index}
            className="atlas-vault-images__row"
            style={{ transform: `translateY(${start - virtualizer.options.scrollMargin}px)`, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
          >
            {files.slice(index * columns, (index + 1) * columns).map((file, col) => {
              const isQueued = pick.kind === 'many' && pick.queued.has(file.path);
              const isSelected = pick.kind === 'one' ? pick.chosen === file.path : pick.selected.has(file.path) || isQueued;
              return (
                <VaultImageCard
                  key={fastScrolling ? col : file.path}
                  file={file}
                  thumbnails={thumbnails}
                  rank={rank}
                  paused={fastScrolling}
                  kind={pick.kind}
                  isSelected={isSelected}
                  isQueued={isQueued}
                  disabled={disabled}
                  onAction={onActionRef.current}
                />
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
