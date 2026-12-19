import React from 'react';
import { t } from '../../i18n';
import type { ScanPhase, ScanStep } from '../../extract/extractionState';
import { ProgressBar } from '../common/primitives';
import { LibraryButton } from '../scan/LibraryButton';
import { ToolButtons } from '../tools/ToolButtons';
import { RecognitionStatus } from './RecognitionStatus';
import { useBookName } from './PanelContext';
import { useExtractionStateOr } from '../scan/useExtraction';

const NOT_READ: ScanPhase = { kind: 'idle' };

/**
 * The book's top row, which moves a floating panel: the PDF's name, how far its reading for statblocks got, how far our
 * recogniser got with a scanned book's pages. Atlas's window buttons stand at its end. While a tool shows its own view
 * over the whole book (`whole`) the reader's bar is gone: the row holds the book's tools then, and the way back to the
 * library where that view shows no bar of its own, and leaves how far the reading got to the reading's own screen.
 * A book is forgotten on the Books tab of Atlas's asset manager. It takes no press or key while an import runs (`inert`).
 */
export function BookHeader({ whole = false, extracts = true, inert = false }: { whole?: boolean; extracts?: boolean; inert?: boolean }): React.JSX.Element {
  const name = useBookName();
  const phase = useExtractionStateOr((state) => state.phase, NOT_READ);
  const found = useExtractionStateOr((state) => state.statblocks.length, 0);
  const step = useExtractionStateOr<ScanStep>((state) => state.step, 'reading');
  const reading = phase.kind === 'reading' || phase.kind === 'stopped';
  const progress = reading ? t('scan.page', { page: phase.page, total: phase.total }) : null;
  return (
    <header className="asi-header asi-book-header" data-atlas-panel-drag="" inert={inert}>
      {whole && step !== 'book' && <LibraryButton />}
      <span className="asi-scan__file">{name}</span>
      {progress && (!whole || step !== 'reading') && (
        <p className="asi-header__meta" role="status">
          <span>{progress}</span>
          <span>{t('found.countLive', { count: found })}</span>
        </p>
      )}
      <span className="asi-header__spacer" />
      {whole && <ToolButtons />}
      {extracts && <RecognitionStatus />}
      {phase.kind === 'reading' && <ProgressBar className="asi-header__progress" value={phase.page - 1} max={phase.total} label={progress ?? ''} valueText={progress ?? ''} />}
    </header>
  );
}
