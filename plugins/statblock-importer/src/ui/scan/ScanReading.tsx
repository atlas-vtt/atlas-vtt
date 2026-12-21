import React, { useId } from 'react';
import { formatList, t } from '../../i18n';
import { Button } from '../common/primitives';
import { usePageCount, usePanel } from '../panel/PanelContext';
import { useExtraction, useExtractionState, useTeaches } from './useExtraction';
import { NameList } from './NameList';
import type { BoxPurpose } from './book/viewerState';

/** Arms the box tool for a statblock the reading missed: one taught on a book that is, else one read by itself. */
type AddStatblock = (purpose: Exclude<BoxPurpose, 'adjust'>) => void;

function StateCard({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <section className="asi-state" role="status">
      <h2 className="asi-state__title">{title}</h2>
      {hint && <p className="asi-muted">{hint}</p>}
      <div className="asi-state__actions">{children}</div>
    </section>
  );
}

/** What stands where the names would: why the reading ended without going on, and the ways on. */
function ReadingState({ onAddStatblock }: { onAddStatblock: AddStatblock }): React.JSX.Element | null {
  const extraction = useExtraction();
  const teaches = useTeaches();
  const { pickPdf } = usePanel();
  const phase = useExtractionState((state) => state.phase);
  const found = useExtractionState((state) => state.statblocks.length);
  const pages = usePageCount();
  if (phase.kind === 'stopped') {
    const from = extraction.resumesAt;
    return (
      <StateCard title={t('scan.stopped', { page: phase.page, total: phase.total })}>
        {found > 0 && <Button type="button" variant="default" size="sm" onClick={() => void extraction.useRead()}>{t('scan.useRead', { count: found })}</Button>}
        <Button type="button" variant={found > 0 ? 'secondary' : 'default'} size="sm" onClick={() => extraction.goOn()}>{from === null ? t('scan.readAgain') : t('scan.readOn', { page: from })}</Button>
      </StateCard>
    );
  }
  if (phase.kind === 'failed') {
    return (
      <StateCard title={t('found.failed', { message: phase.message })}>
        <Button type="button" variant="default" size="sm" onClick={() => extraction.goOn()}>{t('found.tryAgain')}</Button>
      </StateCard>
    );
  }
  if (phase.kind === 'read' && found === 0) {
    return (
      <StateCard title={t('found.zero', { count: pages })} hint={t('scan.zeroHint')}>
        <Button type="button" variant="default" size="sm" onClick={() => {
          onAddStatblock(teaches ? 'teach' : 'add');
          void extraction.useRead();
        }}>{t('book.addStatblock')}</Button>
        <Button type="button" variant="secondary" size="sm" onClick={pickPdf}>{t('found.chooseAnother')}</Button>
      </StateCard>
    );
  }
  return null;
}

/** The pages that could not be read, as one line. */
export function SkippedPages(): React.JSX.Element | null {
  const skipped = useExtractionState((state) => state.skippedPages);
  if (skipped.length === 0) return null;
  return <p className="asi-help">{t('found.pagesSkipped', { count: skipped.length, pages: formatList(skipped.map((page) => String(page + 1))) })}</p>;
}

/** The reading: the count growing, the page it is on, and the names as they are read. */
export function ScanReading({ onAddStatblock }: { onAddStatblock: AddStatblock }): React.JSX.Element {
  const extraction = useExtraction();
  const phase = useExtractionState((state) => state.phase);
  const statblocks = useExtractionState((state) => state.statblocks);
  const countId = useId();
  return (
    <section className="asi-step asi-scan-reading" aria-labelledby={countId}>
      <div className="asi-found__hero">
        <p className="asi-found__count" id={countId}>{t('found.countLive', { count: statblocks.length })}</p>
        {phase.kind === 'reading' && (
          <div className="asi-found__reading">
            <span className="asi-muted">{t('found.reading', { done: phase.page, total: phase.total })}</span>
            <Button type="button" variant="ghost" size="sm" onClick={() => extraction.stop()}>{t('found.stop')}</Button>
          </div>
        )}
      </div>
      <ReadingState onAddStatblock={onAddStatblock} />
      <SkippedPages />
      {statblocks.length > 0 && <NameList statblocks={statblocks} />}
    </section>
  );
}
