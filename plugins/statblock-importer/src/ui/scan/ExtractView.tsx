import React, { useState } from 'react';
import { ScanSearch, TextSelect } from 'lucide-react';
import { t } from '../../i18n';
import type { SystemChoice } from '../../extract/bookSystem';
import { Button, Skeleton } from '../common/primitives';
import { BookSaved } from './book/BookSaved';
import { BookView } from './book/BookView';
import { useBookSession } from '../panel/PanelContext';
import { useExtractionState, useOptionalExtraction } from './useExtraction';
import { ScanReading } from './ScanReading';
import { offeredTemplates, SystemField, useSystems, useTemplates } from './SystemField';
import { UndoDialog } from './UndoDialog';
import type { ViewerAction, ViewerState } from './book/viewerState';

/** The viewer the book's tabs share, with its reducer: Extract's book view draws and hovers on it. */
interface Viewer {
  readonly viewer: ViewerState;
  readonly dispatch: React.Dispatch<ViewerAction>;
}

/**
 * A book never read for statblocks: what Extract does, the game system it is read for (the book's own choice, else the
 * system of Atlas's default collection, else the last book's), and the one way to start, which gives the book its
 * extraction once a system is chosen.
 */
function FindStart(): React.JSX.Element {
  const job = useBookSession();
  const templates = useTemplates(job.atlas);
  const systems = useSystems(job.atlas);
  const [picked, setPicked] = useState<SystemChoice | null>(null);
  const offered = templates ? job.system.offered({ systems, templates: offeredTemplates(systems, templates) }, job.atlas.getSnapshot()?.tokens ?? null) : undefined;
  const value = picked ?? offered;
  return (
    <section className="asi-library-empty asi-find-start" aria-labelledby="asi-find-start">
      <ScanSearch className="asi-library-empty__icon" aria-hidden="true" />
      <h2 className="asi-library-empty__title" id="asi-find-start">{t('reader.findStart.title')}</h2>
      <p className="asi-library-empty__lede">{t('reader.findStart.lede')}</p>
      <div className="asi-find-start__system">
        {templates ? <SystemField templates={templates} systems={systems} value={value} onChange={setPicked} scannedFor={job.scannedFor()} /> : <Skeleton shape="text" width="100%" />}
      </div>
      <Button type="button" variant="default" disabled={value === undefined} onClick={() => {
        if (value !== undefined) job.extract().start(value);
      }}>{t('reader.findStart.start')}</Button>
    </section>
  );
}

/** A book whose PDF does not allow copying its text: why Extract finds nothing in it. */
function NoExtraction(): React.JSX.Element {
  return (
    <section className="asi-library-empty asi-find-start" aria-labelledby="asi-no-extraction">
      <TextSelect className="asi-library-empty__icon" aria-hidden="true" />
      <h2 className="asi-library-empty__title" id="asi-no-extraction">{t('reader.noExtraction.title')}</h2>
      <p className="asi-library-empty__lede">{t('reader.noExtraction.lede')}</p>
    </section>
  );
}

/** Where Extract starts: the way to find statblocks, or why none can be found in this book. */
function Start(): React.JSX.Element {
  return useBookSession().extractable ? <FindStart /> : <NoExtraction />;
}

/** The screen the extraction is on: the reading, the book, saved. */
function Steps({ viewer, dispatch }: Viewer): React.JSX.Element {
  const step = useExtractionState((state) => state.step);
  const hasDraft = useExtractionState((state) => state.draft !== null);
  const unread = useExtractionState((state) => state.phase.kind === 'idle' && state.statblocks.length === 0);
  const [undoing, setUndoing] = useState(false);
  return (
    <>
      {step === 'reading' && (unread ? <Start /> : <ScanReading onAddStatblock={(purpose) => dispatch({ type: 'addBox', for: purpose })} />)}
      {step === 'book' && hasDraft && <BookView viewer={viewer} dispatch={dispatch} onUndo={() => setUndoing(true)} />}
      {step === 'saved' && <BookSaved onUndo={() => setUndoing(true)} />}
      <UndoDialog open={undoing} onClose={() => setUndoing(false)} />
    </>
  );
}

/** A book's Extract tab: its start until the book has an extraction, then the screen the extraction is on. */
export function ExtractView({ viewer, dispatch }: Viewer): React.JSX.Element {
  return useOptionalExtraction() ? <Steps viewer={viewer} dispatch={dispatch} /> : <Start />;
}
