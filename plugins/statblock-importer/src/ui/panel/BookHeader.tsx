import React, { useRef } from 'react';
import { LabelTooltip } from '../common/primitives';
import { useTextCut } from '../common/useTextCut';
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
 * The book's top row, which moves a floating panel: at its start the book's tools, then how far its reading for
 * statblocks got and how far our recogniser got with a scanned book's pages; the PDF's name on the panel's middle; the
 * panel's window buttons alone at its end. In every mode, so the panel has two rows above its pages, never three. While
 * a tool shows its own view over the whole book (`whole`) the reader's bar is gone: the row starts with the way back to
 * the library where that view shows no bar of its own, and leaves how far the reading got to the reading's own screen.
 * A book is forgotten on the Books tab of Atlas's asset manager. It takes no press or key while an import runs (`inert`).
 */
export function BookHeader({ whole = false, extracts = true, inert = false }: { whole?: boolean; extracts?: boolean; inert?: boolean }): React.JSX.Element {
  const name = useBookName();
  const title = useRef<HTMLSpanElement>(null);
  // The name gives the tools and the window buttons their room, cut at its end: then its tooltip shows it whole.
  const cut = useTextCut(title, name);
  const phase = useExtractionStateOr((state) => state.phase, NOT_READ);
  const found = useExtractionStateOr((state) => state.statblocks.length, 0);
  const step = useExtractionStateOr<ScanStep>((state) => state.step, 'reading');
  const reading = phase.kind === 'reading' || phase.kind === 'stopped';
  const progress = reading ? t('scan.page', { page: phase.page, total: phase.total }) : null;
  return (
    <header className="asi-header asi-book-header" data-atlas-panel-drag="" inert={inert}>
      <div className="asi-book-header__start">
        {whole && step !== 'book' && <LibraryButton />}
        <ToolButtons />
        {progress && (!whole || step !== 'reading') && (
          <p className="asi-header__meta" role="status">
            <span>{progress}</span>
            <span>{t('found.countLive', { count: found })}</span>
          </p>
        )}
        {extracts && <RecognitionStatus />}
      </div>
      <LabelTooltip label={name} shown={cut}>
        <span ref={title} className="asi-scan__file">{name}</span>
      </LabelTooltip>
      {phase.kind === 'reading' && <ProgressBar className="asi-header__progress" value={phase.page - 1} max={phase.total} label={progress ?? ''} valueText={progress ?? ''} />}
    </header>
  );
}
