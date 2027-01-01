import React from 'react';
import { t } from '../../i18n';
import { holdsReading } from '../../scanJob/book/tokenDraft';
import type { RecognitionState } from '../../scanJob/recognition/bookRecognition';
import { Button, ProgressBar } from '../common/primitives';
import { useExtractionStateOr, useOptionalExtraction } from '../scan/useExtraction';

const IDLE: RecognitionState = { kind: 'idle' };

/**
 * How far our recogniser got with a scanned book's pages, in the book's top row in both modes, so the book is read
 * meanwhile: a bar and Stop while it runs, Go on once the book was read and the recognition stopped or failed.
 */
export function RecognitionStatus(): React.JSX.Element | null {
  const extraction = useOptionalExtraction();
  const state = useExtractionStateOr((each) => each.recognition, IDLE);
  const read = useExtractionStateOr((each) => holdsReading(each.draft) || each.phase.kind === 'read', false);
  const recognition = extraction?.recognition;
  if (!recognition || state.kind === 'idle' || state.kind === 'done') return null;
  const said = state.kind === 'failed'
    ? t('recognition.failed', { message: state.message })
    : t(state.kind === 'running' ? 'recognition.running' : 'recognition.stopped', { done: state.done, total: state.total });
  return (
    <>
      <p className="asi-header__meta asi-header__recognition" role="status">
        <span>{said}</span>
        {state.kind === 'running' && <Button type="button" variant="ghost" size="sm" onClick={() => recognition.stop()}>{t('recognition.stop')}</Button>}
        {state.kind !== 'running' && read && <Button type="button" variant="ghost" size="sm" onClick={() => recognition.go()}>{t('recognition.goOn')}</Button>}
      </p>
      {state.kind === 'running' && <ProgressBar className="asi-header__progress" value={state.done} max={Math.max(1, state.total)} label={said} valueText={said} />}
    </>
  );
}
