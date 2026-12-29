import React from 'react';
import { formatList, t } from '../../../i18n';
import { nextStatblock } from '../../../scanJob/book/nextStatblock';
import { roleOfKey } from '../../../ownSchema/tokenFields';
import { statblockAt } from '../../../scanJob/book/ground';
import { statblockName } from '../../../scanJob/scanJobTypes';
import type { FixResult } from '../../../teach/fixResult';
import type { BookUndo } from '../../../extract/extractionState';
import { Button } from '../../common/primitives';
import { usePageCount } from '../../panel/PanelContext';
import { useBookWork, useExtractionState, useTeaches } from '../useExtraction';
import { useBookView, useDraft } from './BookContext';
import { fixLine, teachLine } from './teachTexts';
import { useChecks } from './useChecks';
import { CorrectionLine, TokenPointLine } from './CorrectionLine';
import { armedValue } from './subject';
import { TOKEN_LABELS } from './TokenLine';
import { useOwnActions } from './useFixActions';
import { useSubject } from './useSubject';
import { useTemplateFields } from './useTemplateFields';
import type { ViewerState } from './viewerState';

/** Paths named one by one in a line about files. */
const NAMED_PATHS = 3;

function named(paths: readonly string[]): string {
  const shown = paths.slice(0, NAMED_PATHS);
  return formatList(paths.length > shown.length ? [...shown, t('scan.fit.lackMore', { count: paths.length - shown.length })] : shown);
}

/** A field's label on a statblock's template, its key where the template has none. */
function useLabel(statblockId: string | null, key: string): string {
  const draft = useDraft();
  const statblock = draft.statblocks.find((each) => each.id === statblockId) ?? null;
  return useTemplateFields(statblock).find((field) => field.key === key)?.label ?? key;
}

/**
 * What the last fix did, with the ways on: Show turns to the next statblock it changed, Undo takes it out of the
 * teaching, Change those too gives the statblocks that kept a value the user checked the new reading's, and Show
 * beside the fixes it differs from turns to the first of them.
 */
function FixLine({ result }: { result: FixResult }): React.JSX.Element {
  const { teacher } = useBookWork();
  const work = useBookWork();
  const draft = useDraft();
  const { viewer, dispatch } = useBookView();
  const pageCount = usePageCount();
  const own = statblockAt(draft.statblocks, result.fix.statblock);
  const label = useLabel(own?.id ?? null, result.fix.key);
  const line = fixLine(result, label, own?.id ?? null, (own && statblockName(own)) ?? t('scan.unnamed'));
  const show = (ids: readonly string[]): void => {
    const next = nextStatblock(draft, viewer, (statblock) => ids.includes(statblock.id));
    if (next) dispatch({ type: 'goto', page: next.page, pageCount, show: next.statblockId });
  };
  /** The whole step, the tick it set too, while nothing was done since; else the fix alone. */
  const takeBack = (): void => {
    if (work.history?.endsWith(result.fix)) work.history.undo();
    else void teacher?.unfix((fix) => fix === result.fix);
  };
  const { key } = result.fix;
  const changeToo = (): void => {
    const kept = draft.statblocks.filter((statblock) => result.kept.includes(statblock.id));
    work.history?.step(null, () => {
      for (const statblock of kept) work.book.edit({ type: 'resetField', id: statblock.id, key });
      void teacher?.unfix((fix) => fix.key === key && fix.value.kind === 'right' && statblockAt(kept, fix.statblock) !== null);
    });
  };
  const differing = draft.statblocks.filter((statblock) => result.differ.some((fix) => statblockAt([statblock], fix.statblock) !== null)).map((statblock) => statblock.id);
  return (
    <div className="asi-book-status asi-book-status--fix" role="status">
      <span>{line.said}</span>
      {line.others.length > 0 && <Button type="button" variant="ghost" size="sm" onClick={() => show(line.others)}>{t('fix.show')}</Button>}
      {teacher && <Button type="button" variant="ghost" size="sm" onClick={takeBack}>{t('fix.undo')}</Button>}
      {line.kept && (
        <>
          <span>{line.kept.said}</span>
          <Button type="button" variant="ghost" size="sm" onClick={changeToo}>{line.kept.action}</Button>
        </>
      )}
      {line.differ && (
        <>
          <span>{line.differ}</span>
          <Button type="button" variant="ghost" size="sm" onClick={() => show(differing)}>{t('fix.show')}</Button>
        </>
      )}
    </div>
  );
}

/** The line of a value fixed on a book of scanned pages: that statblock alone took it. */
function FixedHereLine({ statblockId, keyName }: { statblockId: string; keyName: string }): React.JSX.Element {
  return <p className="asi-book-status" role="status">{t('fix.here', { field: useLabel(statblockId, keyName) })}</p>;
}

/** The files the last undo could not put back, named. */
function failedFiles({ failed = [] }: BookUndo): string[] {
  return failed.length > 0 ? [t('book.undoneFailed', { count: failed.length, files: named(failed) })] : [];
}

/** What the last undo of tokens did, in words of tokens: those taken out of Atlas and those that stay, and pictures beside the notes. */
function tokensUndone(undone: BookUndo): string {
  const changed = undone.changed ?? 0;
  return [
    t('tokens.undone'),
    ...(undone.tokens > 0 ? [t('book.undoneTokens', { count: undone.tokens })] : []),
    ...(changed > 0 ? [t('book.undoneKeptTokens', { count: changed })] : []),
    ...(undone.removed.length > 0 ? [t('tokens.undonePictures', { count: undone.removed.length })] : []),
    ...(undone.kept.length > 0 ? [t('book.undoKept', { count: undone.kept.length, files: named(undone.kept) })] : []),
    ...failedFiles(undone),
  ].join(' ');
}

/** One line over the spread: what the tool asks for, how the save goes, what went wrong, what checking says, what a fix did. It takes no room. */
export function StatusLine({ viewer }: { viewer: ViewerState }): React.JSX.Element | null {
  const teaches = useTeaches();
  const draft = useDraft();
  const saving = useExtractionState((state) => state.saving);
  const undone = useExtractionState((state) => state.undone);
  const teach = useExtractionState((state) => state.teach);
  // After an import nothing is drawn on the pages until the book is taken up again: no hint asks for it.
  const resting = useExtractionState((state) => state.step === 'saved');
  const armed = armedValue(useSubject(viewer));
  const pointing = useLabel(armed?.statblockId ?? null, armed?.key ?? '');
  const own = useOwnActions();
  const shown = draft.statblocks.find((each) => each.id === (armed?.statblockId ?? viewer.shown));
  const role = shown && armed ? roleOfKey(armed.key) : null;
  const { items } = useChecks();
  const teaching = teaches ? teachLine(teach.state, items.length, draft.statblocks.some((statblock) => statblock.included), own !== null) : null;
  let text: string | null = null;
  let alert = false;
  if (viewer.tool.kind === 'crop' && viewer.tool.for.kind === 'art') {
    const { statblockId } = viewer.tool.for;
    const statblock = draft.statblocks.find((candidate) => candidate.id === statblockId);
    text = t('book.cropHint', { name: (statblock && statblockName(statblock)) ?? t('scan.unnamed') });
  } else if (viewer.tool.kind === 'box') {
    const { partOf } = viewer.tool;
    const whole = draft.statblocks.find((candidate) => candidate.id === partOf);
    text = partOf === null ? t('book.boxHint') : t('book.partHint', { name: (whole && statblockName(whole)) ?? t('scan.unnamed') });
  } else if (saving.kind === 'failed') [text, alert] = [t('book.saveFailed', { message: saving.message }), true];
  else if (saving.kind === 'partial') [text, alert] = [t('book.savePartial', { count: saving.failed.length, files: named(saving.failed.map((file) => file.path)) }), true];
  else if (viewer.mode === 'tokens') text = undone ? tokensUndone(undone) : resting ? null : t('book.tokenHint');
  else if (teaches && teach.state.phase.kind === 'reading' && teach.state.step > 0 && teach.result === null) text = t('teach.reading');
  else if (own && role && shown) return <TokenPointLine field={t(TOKEN_LABELS[role])} name={(shown && statblockName(shown)) ?? t('scan.unnamed')} onNone={() => own.said(shown, { kind: 'role', role, at: null })} />;
  else if (teach.result) return 'correction' in teach.result ? <CorrectionLine result={teach.result} /> : <FixLine result={teach.result} />;
  else if (viewer.fixedHere) return <FixedHereLine statblockId={viewer.fixedHere.statblockId} keyName={viewer.fixedHere.key} />;
  else if (armed) text = t('fix.pointHint', { field: pointing });
  else if (teaching) [text, alert] = [teaching.text, teaching.alert];
  else if (undone) {
    const parts = [t('book.undone', { count: undone.removed.length })];
    if (undone.restored.length > 0) parts.push(t('book.undoneRestored', { count: undone.restored.length }));
    if (undone.tokens > 0) parts.push(t('book.undoneTokens', { count: undone.tokens }));
    if ((undone.changed ?? 0) > 0) parts.push(t('book.undoneKeptTokens', { count: undone.changed ?? 0 }));
    if (undone.kept.length > 0) parts.push(t('book.undoKept', { count: undone.kept.length, files: named(undone.kept) }));
    parts.push(...failedFiles(undone));
    text = parts.join(' ');
  }
  if (!text && own && shown?.doubts.some((doubt) => doubt.kind === 'box-of-two') && !shown.accepted?.includes('box-of-two')) text = t('print.doubt.two');
  if (!text && own && viewer.picked && viewer.mark === null && viewer.tool.kind === 'browse' && !resting) text = t('mark.hint');
  if (!text) return null;
  return <p className="asi-book-status" role={alert ? 'alert' : 'status'} data-alert={alert || undefined}>{text}</p>;
}
