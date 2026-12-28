import './statblock-import.scss';
import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { App } from 'obsidian';
import { Search } from 'lucide-react';
import { ObsidianMenuDropdown } from '../../shared/ObsidianMenuDropdown';
import { Button } from '../../primitives/button';
import { ProgressStatus } from '../../primitives/ProgressStatus';
import { useFrameProgress } from '../../primitives/useFrameProgress';
import { StatblockTokenImportService, clearStatblockScanCache } from '../../../../services/StatblockTokenImportService';
import { statblockPreviewImages } from '../token-creator/statblockPreviewImages';
import type { PreviewImage } from '../token-creator/types';
import type { StatblockImportCandidate } from '../../../../services/statblockImportCandidates';
import { VaultImageThumbnails } from '../vault-images/vaultImageThumbnails';
import { StatblockList } from './StatblockList';
import { Skeleton, SkeletonGroup, skeletonTextWidth } from '../../primitives/Skeleton';
import { t } from '../../../../i18n';

const SCAN_SKELETON_ROWS = 6;

/** The list a scan will fill, as placeholder rows; the progress line above it says what is happening. */
function ScanSkeleton(): React.JSX.Element {
  return (
    <SkeletonGroup className="atlas-statblock-import__list">
      {Array.from({ length: SCAN_SKELETON_ROWS }, (_, index) => (
        <div key={index} className="atlas-statblock-import__pending-row">
          <Skeleton className="atlas-statblock-import__pending-check" />
          <Skeleton className="atlas-statblock-import__pending-portrait" />
          <span className="atlas-statblock-import__identity">
            <strong><Skeleton shape="text" width={skeletonTextWidth(index, 40)} /></strong>
            <span><Skeleton shape="text" width={skeletonTextWidth(index + 2, 60)} /></span>
          </span>
        </div>
      ))}
    </SkeletonGroup>
  );
}

interface Props {
  app: App;
  collection?: string;
  queuedPaths: readonly string[];
  onAdd: (images: PreviewImage[]) => void;
  onClose: () => void;
  controller: AbortController;
  onRunningChange?: (running: boolean) => void;
}
export function StatblockImportContent({ app, collection, queuedPaths, onAdd, onClose, controller, onRunningChange }: Props): React.JSX.Element {
  const importer = useMemo(() => new StatblockTokenImportService(app), [app]);
  const thumbnails = useMemo(() => new VaultImageThumbnails(app), [app]);
  useEffect(() => () => thumbnails.dispose(), [thumbnails]);
  const [rows, setRows] = useState<StatblockImportCandidate[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [layout, setLayout] = useState('');
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [scanVersion, setScanVersion] = useState(0);
  const { progress: scanned, report: reportScan, clear: clearScan } = useFrameProgress();
  const { progress: loadedImages, report: reportImages, clear: clearImages } = useFrameProgress();
  const layoutId = useId();
  const queued = useMemo(() => new Set(queuedPaths), [queuedPaths]);
  const queuedRef = useRef(queued);
  queuedRef.current = queued;
  const [scrollElement, setScrollElement] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    setError('');
    clearScan();
    void importer.scan(controller.signal, reportScan, collection).then(next => {
      if (!mounted || controller.signal.aborted) return;
      setRows(next);
      setLayout('');
      setSelected(new Set(next.filter(row => row.status === 'ready' && !row.otherCollections?.length && !queuedRef.current.has(row.path)).map(row => row.path)));
    }).catch((reason: unknown) => {
      if (mounted) setError(reason instanceof Error ? reason.message : t('sbImport.scanFailed'));
    }).finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [app, importer, controller, collection, scanVersion, clearScan, reportScan]);

  const unspecified = t('sbImport.unspecified');
  const layoutOptions = useMemo(() => Object.fromEntries<string>([
    ['', t('sbImport.allLayouts')] as const,
    ...[...new Set(rows.map(row => row.layoutName ?? unspecified))].sort().map(name => [name, name] as const),
  ]), [rows, unspecified]);
  const scopedRows = useMemo(
    () => (layout ? rows.filter(row => (row.layoutName ?? unspecified) === layout) : rows),
    [rows, layout, unspecified],
  );
  const indexedRows = useMemo(
    () => scopedRows.map(row => ({ row, search: `${row.name} ${row.path}`.toLowerCase() })),
    [scopedRows],
  );
  const { readyCount, importedCount, attentionCount } = useMemo(() => {
    let readyCount = 0;
    let importedCount = 0;
    for (const row of scopedRows) {
      if (row.status === 'ready') readyCount++;
      else if (row.status === 'imported') importedCount++;
    }
    return { readyCount, importedCount, attentionCount: scopedRows.length - readyCount - importedCount };
  }, [scopedRows]);
  const selectedRows = useMemo(
    () => scopedRows.filter(row => selected.has(row.path) && !queued.has(row.path)),
    [scopedRows, selected, queued],
  );
  const filtered = useMemo(() => {
    const needle = query.toLowerCase();
    if (!needle) return scopedRows;
    const matches: StatblockImportCandidate[] = [];
    for (const entry of indexedRows) {
      if (entry.search.includes(needle)) matches.push(entry.row);
    }
    return matches;
  }, [scopedRows, indexedRows, query]);
  const disabled = loading || running;
  const toggle = useCallback((path: string): void => {
    setSelected(current => { const next = new Set(current); if (next.has(path)) next.delete(path); else next.add(path); return next; });
  }, []);
  const startImport = async (): Promise<void> => {
    if (running || !selectedRows.length) return;
    setRunning(true);
    onRunningChange?.(true);
    setError('');
    clearImages();
    try {
      const images = await statblockPreviewImages(app, selectedRows, controller.signal, reportImages);
      if (!controller.signal.aborted) onAdd(images);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t('sbImport.loadFailed'));
    } finally { setRunning(false); onRunningChange?.(false); }
  };

  return (
    <>
      <div ref={setScrollElement} className="atlas-token-creator__previews atlas-statblock-import">
        <p className="atlas-statblock-import__intro">{t('sbImport.intro')}</p>
        {error && <p role="alert" className="atlas-statblock-import__error">{error}</p>}
        {loading ? (
          <>
            <div className="atlas-statblock-import__scanning">
              <ProgressStatus task={{ label: t('sbImport.scanningNotes'), done: scanned?.done ?? 0, total: scanned?.total ?? 0 }} />
            </div>
            <ScanSkeleton />
          </>
        ) : (
          <>
            <div className="atlas-statblock-import__summary" role="status">
              <strong>{readyCount} ready</strong><span>{importedCount} already imported</span><span>{attentionCount} need attention</span>
            </div>
            <div className="atlas-statblock-import__controls">
              <label htmlFor={layoutId}>{t('sbImport.layout')}</label>
              <ObsidianMenuDropdown
                id={layoutId}
                value={layout}
                onChange={setLayout}
                disabled={disabled}
                placeholder={t('sbImport.allLayouts')}
                options={layoutOptions}
              />
            </div>
            <div className="atlas-statblock-import__controls">
              <label className="atlas-statblock-import__search"><Search size={16} /><input type="search" aria-label={t('sbImport.search')} placeholder={t('sbImport.searchPlaceholder')} value={query} onChange={e => setQuery(e.target.value)} /></label>
            </div>
            <div className="atlas-statblock-import__selection">
              <Button variant="ghost" size="sm" disabled={disabled} onClick={() => setSelected(current => new Set([...current, ...filtered.filter(r => r.status === 'ready' && !queued.has(r.path)).map(r => r.path)]))}>{t('sbImport.selectShown')}</Button>
              <Button variant="ghost" size="sm" disabled={disabled || selectedRows.length === 0} onClick={() => setSelected(new Set())}>{t('dice.clearSelection')}</Button>
              <span>{selectedRows.length} selected</span>
            </div>
            {filtered.length > 0
              ? <StatblockList app={app} rows={filtered} selected={selected} queued={queued} disabled={disabled} scrollElement={scrollElement} thumbnails={thumbnails} onToggle={toggle} />
              : <p>{query ? t('sbImport.noMatch') : t('sbImport.noneFoundInVault')}</p>}
          </>
        )}
      </div>
      <footer className="atlas-token-creator__footer atlas-statblock-import__footer">
        <ProgressStatus task={running ? { label: t('sbImport.loadingImagesStatus'), done: loadedImages?.done ?? 0, total: loadedImages?.total ?? selectedRows.length } : null}>
          <Button variant="ghost" disabled={disabled} onClick={() => { clearStatblockScanCache(app); setScanVersion(v => v + 1); }}>{t('sbImport.scanAgain')}</Button>
        </ProgressStatus>
        <div className="atlas-token-creator__actions">
          <Button variant="outline" onClick={onClose}>{t('sbImport.back')}</Button>
          <Button disabled={disabled || selectedRows.length === 0 || Boolean(error)} onClick={() => { void startImport(); }}>{running ? t('sbImport.loadingImages') : t('sbImport.addN', { count: selectedRows.length })}</Button>
        </div>
      </footer>
    </>
  );
}
