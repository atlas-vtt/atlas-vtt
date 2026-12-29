import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { unionAll } from '../../../geometry/rect';
import { t, type MessageKey } from '../../../i18n';
import { pathAt } from '../../../scanJob/fieldRegions';
import type { DraftStatblock } from '../../../scanJob/book/bookDraft';
import { Button } from '../../common/primitives';
import { placed, type PageSize } from '../../read/placed';
import { useBookView } from './BookContext';
import { correctionFor, labelIn, markedOn, textOfWords, wordsInside, type Mark, type MarkKind } from './markWords';
import { FieldHighlight } from './PageOverlays';
import type { PageWord } from './pointWords';
import { useOwnActions } from './useFixActions';
import { useTemplateFields } from './useTemplateFields';

const KINDS: readonly (readonly [MarkKind, MessageKey])[] = [['name', 'mark.name'], ['value', 'mark.value'], ['entry', 'mark.entry'], ['joined', 'mark.joined'], ['printed', 'mark.printed']];

/** The label of the value just said to be one, as the page prints it, for the user to change; Enter sets it. */
function LabelField({ initial, onSet }: { initial: string; onSet: (label: string) => void }): React.JSX.Element {
  const [label, setLabel] = useState(initial);
  const set = (): void => {
    if (label.trim() !== '') onSet(label);
  };
  return (
    <>
      <input
        className="asi-value-card__input"
        aria-label={t('mark.label')}
        placeholder={t('mark.label')}
        value={label}
        autoFocus
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => setLabel(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          event.stopPropagation();
          set();
        }}
      />
      <Button type="button" variant="secondary" size="sm" disabled={label.trim() === ''} onClick={set}>{t('ask.set')}</Button>
    </>
  );
}

/**
 * The words marked on the page, lit, and beside them the one question about them: what they are. A value goes with its
 * label. It stands under the words, over them where the page ends, and never beyond the page's edge.
 */
export function MarkChoice({ mark, statblock, words, page }: { mark: Mark; statblock: DraftStatblock; words: readonly PageWord[]; page: PageSize }): React.JSX.Element | null {
  const { viewer } = useBookView();
  const own = useOwnActions();
  const fields = useTemplateFields(statblock);
  const bar = useRef<HTMLDivElement>(null);
  const [naming, setNaming] = useState(false);
  const known = useMemo(() => {
    const path = pathAt(statblock, mark.page, mark.rects);
    return fields.find((field) => field.key === path?.split('.')[0])?.label ?? null;
  }, [fields, statblock, mark]);
  const labelled = useMemo(() => labelIn(markedOn(words, mark), wordsInside(words, mark.page, statblock), known), [words, mark, statblock, known]);
  const box = unionAll(mark.rects);
  const low = box !== null && box[3] > 0.85 * page.height;
  // The bar starts at the words and moves left as far as the page's edge asks.
  useLayoutEffect(() => {
    const element = bar.current;
    const sheet = element?.offsetParent;
    if (!element || !sheet || !box) return;
    const left = (box[0] / Math.max(1, page.width)) * sheet.clientWidth;
    element.style.left = `${Math.max(0, Math.min(left, sheet.clientWidth - element.offsetWidth))}px`;
  }, [box, page.width, naming, viewer.zoom]);
  if (!own || !box) return null;
  const say = (kind: MarkKind, label = ''): void => own.said(statblock, correctionFor(kind, mark, labelled, label));
  const at = placed(box, page);
  return (
    <>
      <FieldHighlight rects={mark.rects} page={page} />
      <div
        ref={bar}
        className="asi-mark-choice"
        role="group"
        aria-label={t('mark.what')}
        style={low ? { bottom: `calc(100% - ${String(at.top)})` } : { top: `calc(${String(at.top)} + ${String(at.height)})` }}
        // A press here is the choice's: it marks no words under it.
        onPointerDown={(event) => event.stopPropagation()}
      >
        {naming
          ? <LabelField initial={textOfWords(labelled.label)} onSet={(label) => say('value', label)} />
          : KINDS.map(([kind, label]) => <Button key={kind} type="button" variant="ghost" size="sm" onClick={() => (kind === 'value' ? setNaming(true) : say(kind))}>{t(label)}</Button>)}
      </div>
    </>
  );
}
