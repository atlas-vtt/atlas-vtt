import React, { useEffect, useState } from 'react';
import { ScanText, TextSelect } from 'lucide-react';
import { t } from '../../i18n';
import { readingRoute } from '../../scanJob/reading/readingRoute';
import { Button, Skeleton, SkeletonGroup } from '../common/primitives';
import { BookView } from './book/BookView';
import { useBookSession } from '../panel/PanelContext';
import { useExtractionState, useOptionalExtraction } from './useExtraction';
import { ScanReading } from './ScanReading';
import { StartPage } from './StartPage';
import { UndoDialog } from './UndoDialog';
import type { ViewerAction, ViewerState } from './book/viewerState';

/** The viewer the book's tabs share, with its reducer: Extract's book view draws and hovers on it. */
interface Viewer {
  readonly viewer: ViewerState;
  readonly dispatch: React.Dispatch<ViewerAction>;
}

/** A scanned book not read yet: why it has to be, and the way to start. */
function ScanStart(): React.JSX.Element {
  const job = useBookSession();
  return (
    <StartPage icon={ScanText} title={t('reader.findStart.title')} lede={t('reader.findStart.lede')}>
      <Button type="button" variant="default" onClick={() => job.extract().goOn()}>{t('reader.findStart.start')}</Button>
    </StartPage>
  );
}

/** A book with text opens at once, for its statblocks to be drawn. */
function Opening(): React.JSX.Element {
  const job = useBookSession();
  useEffect(() => job.extract().goOn(), [job]);
  return <SkeletonGroup label={t('scan.fit.loading')}><Skeleton shape="text" width="40%" /></SkeletonGroup>;
}

/** A book whose PDF does not allow copying its text: why Extract finds nothing in it. */
function NoExtraction(): React.JSX.Element {
  return <StartPage icon={TextSelect} title={t('reader.noExtraction.title')} lede={t('reader.noExtraction.lede')} />;
}

/** Where Extract starts: at once, at the reading a scanned book needs first, or with why nothing can be read in this book. */
function Start(): React.JSX.Element {
  const job = useBookSession();
  if (!job.extractable) return <NoExtraction />;
  return readingRoute(job.document.info).kind === 'scan' ? <ScanStart /> : <Opening />;
}

/** The screen the extraction is on: the reading, or the book. */
function Steps({ viewer, dispatch }: Viewer): React.JSX.Element {
  const step = useExtractionState((state) => state.step);
  const hasDraft = useExtractionState((state) => state.draft !== null);
  const unread = useExtractionState((state) => state.phase.kind === 'idle');
  const [undoing, setUndoing] = useState(false);
  return (
    <>
      {step === 'reading' && (unread ? <Start /> : <ScanReading />)}
      {step !== 'reading' && hasDraft && <BookView viewer={viewer} dispatch={dispatch} onUndo={() => setUndoing(true)} />}
      <UndoDialog open={undoing} onClose={() => setUndoing(false)} />
    </>
  );
}

/** A book's Extract tab: its start until the book is open for its statblocks to be drawn, then the screen the extraction is on. */
export function ExtractView({ viewer, dispatch }: Viewer): React.JSX.Element {
  return useOptionalExtraction() ? <Steps viewer={viewer} dispatch={dispatch} /> : <Start />;
}
