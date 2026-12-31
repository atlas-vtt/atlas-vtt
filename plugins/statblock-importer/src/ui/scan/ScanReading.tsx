import React from 'react';
import { ScanText } from 'lucide-react';
import { formatList, t } from '../../i18n';
import { Button } from '../common/primitives';
import { StartPage } from './StartPage';
import { useExtraction, useExtractionState } from './useExtraction';

/** The pages that could not be read, as one line. */
function SkippedPages(): React.JSX.Element | null {
  const skipped = useExtractionState((state) => state.skippedPages);
  if (skipped.length === 0) return null;
  return <p className="asi-library-empty__lede">{t('found.pagesSkipped', { count: skipped.length, pages: formatList(skipped.map((page) => String(page + 1))) })}</p>;
}

/** A scanned book read before its statblocks can be drawn: the page it is on and the way to stop, or why it ended before its last page and the way on. */
export function ScanReading(): React.JSX.Element {
  const extraction = useExtraction();
  const phase = useExtractionState((state) => state.phase);
  const from = extraction.resumesAt;
  const again = from === null ? t('scan.readAgain') : t('scan.readOn', { page: from });
  return (
    <StartPage
      icon={ScanText}
      title={t('scan.preparing')}
      lede={phase.kind === 'reading' ? t('found.reading', { done: phase.page, total: phase.total })
        : phase.kind === 'failed' ? t('found.failed', { message: phase.message })
          : phase.kind === 'stopped' ? t('scan.stopped', { page: phase.page, total: phase.total }) : ''}
    >
      <SkippedPages />
      {phase.kind === 'reading' && <Button type="button" variant="secondary" onClick={() => extraction.stop()}>{t('found.stop')}</Button>}
      {phase.kind === 'failed' && <Button type="button" variant="default" onClick={() => extraction.goOn()}>{t('found.tryAgain')}</Button>}
      {phase.kind === 'stopped' && <Button type="button" variant="default" onClick={() => extraction.goOn()}>{again}</Button>}
    </StartPage>
  );
}
