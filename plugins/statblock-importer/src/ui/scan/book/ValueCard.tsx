import React, { useEffect, useId, useRef, useState } from 'react';
import { Crosshair } from 'lucide-react';
import { t } from '../../../i18n';
import type { DraftStatblock } from '../../../scanJob/book/bookDraft';
import type { ValueCheck } from '../../../textReader/teach/fixes/nextCheck';
import { Button, LabelTooltip } from '../../common/primitives';
import { useBookView } from './BookContext';
import { isRecordValue, textOf } from './fieldValues';
import type { FieldValue } from '../../../atlasModel/statblocks/model/templateTypes';
import { useFixActions } from './useFixActions';
import { useTemplateFields } from './useTemplateFields';
import type { FollowUp } from './viewerState';

/** How the card says what was read: the value, nothing, or words that fit no field. */
function readSentence(statblock: DraftStatblock, key: string, check: ValueCheck | null): string {
  if (statblock.doubts.some((doubt) => doubt.flag === `field-misfit:${key}`)) return t('ask.misfit');
  return statblock.fields[key] === undefined || check?.why === 'empty' ? t('ask.unread') : t('ask.read');
}

/** A value as one short line on the card: a list of entries by their names. */
function shortText(value: FieldValue | undefined): string {
  if (!Array.isArray(value)) return textOf(value);
  const names = value.map((item) => (isRecordValue(item) && typeof item.name === 'string' ? textOf(item.name) : null));
  return names.every((name) => name !== null) ? names.join(', ') : textOf(value);
}

/** The value typed on the card: Enter sets it, Escape goes back. */
function TypeField({ label, initial, onSet, onCancel }: { label: string; initial: string; onSet: (text: string) => void; onCancel: () => void }): React.JSX.Element {
  const [text, setText] = useState(initial);
  return (
    <div className="asi-value-card__type">
      <input
        className="asi-value-card__input"
        aria-label={label}
        value={text}
        // The card opens to type: the field takes the keys at once.
        autoFocus
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && text.trim() !== '') onSet(text.trim());
          else if (event.key === 'Escape') onCancel();
          else return;
          event.preventDefault();
          event.stopPropagation();
        }}
      />
      <Button type="button" variant="secondary" size="sm" disabled={text.trim() === ''} onClick={() => onSet(text.trim())}>{t('ask.set')}</Button>
    </div>
  );
}

interface ValueCardProps {
  readonly statblock: DraftStatblock;
  readonly valueKey: string;
  /** The question the card answers; `null` for a card that stands for a follow-up only. */
  readonly check: ValueCheck | null;
  readonly followUp: FollowUp | null;
  /** The page is armed for the value (`subject.ts`). */
  readonly armed: boolean;
}

/**
 * The question about one value of the statblock the strip shows, under its sheet: what
 * was read, and the answers, each for this statblock; the line after a fix says when the reading carried it further.
 * Point on page arms the page: a drag over the right words is the fix, and what it could not settle asks here.
 */
export function ValueCard({ statblock, valueKey: key, check, followUp, armed }: ValueCardProps): React.JSX.Element {
  const { dispatch } = useBookView();
  const actions = useFixActions();
  const fields = useTemplateFields(statblock);
  const heading = useId();
  const root = useRef<HTMLDivElement>(null);
  const [typing, setTyping] = useState(false);
  const label = fields.find((field) => field.key === key)?.label ?? key;
  const done = (): void => {
    setTyping(false);
    dispatch({ type: 'card', card: null });
  };
  const asking = followUp === null && !typing;

  // Enter answers Right while the card asks and no field has the keys: of this book alone, where another is open beside it.
  useEffect(() => {
    const book = root.current?.closest<HTMLElement>('.asi-book-shell');
    if (!asking || !book) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      if (event.key !== 'Enter' || target?.closest('input, textarea, [contenteditable="true"], button')) return;
      event.preventDefault();
      actions.right(statblock, key);
    };
    book.addEventListener('keydown', onKey);
    return () => book.removeEventListener('keydown', onKey);
  }, [asking, actions, statblock, key]);

  const point = t('fix.point');
  let body: React.ReactNode;
  if (followUp?.kind === 'outside') {
    body = (
      <>
        <p className="asi-question__text">{t('fix.outside')}</p>
        <div className="asi-question__answers">
          <Button type="button" variant="secondary" size="sm" onClick={() => { actions.addPart(statblock, key, followUp); done(); }}>{t('fix.addPart')}</Button>
        </div>
      </>
    );
  } else if (followUp || typing) {
    const sentence = followUp?.kind === 'bad-text' ? t('fix.badText', { text: followUp.text }) : followUp?.kind === 'no-text' ? t('fix.noText') : null;
    const initial = followUp?.kind === 'bad-text' || followUp?.kind === 'type' ? followUp.text : textOf(statblock.fields[key]);
    body = (
      <>
        {sentence && <p className="asi-question__text">{sentence}</p>}
        <TypeField
          label={label}
          initial={initial}
          onCancel={done}
          onSet={(text) => {
            actions.typed(statblock, key, text);
            done();
          }}
        />
      </>
    );
  } else {
    const value = statblock.fields[key];
    body = (
      <>
        <p className="asi-question__text">
          {readSentence(statblock, key, check)}
          {value !== undefined && <span className="asi-value-card__value">{shortText(value)}</span>}
        </p>
        <div className="asi-question__answers">
          <LabelTooltip label={point}>
            <Button type="button" variant="ghost" size="icon" className="asi-question__point" aria-label={point} aria-pressed={armed} onClick={() => dispatch(armed ? { type: 'cancel' } : { type: 'point', statblockId: statblock.id, key, turn: statblock.page })}><Crosshair aria-hidden /></Button>
          </LabelTooltip>
          <Button type="button" variant="secondary" size="sm" onClick={() => actions.right(statblock, key)}>{t('ask.right')}</Button>
          <Button type="button" variant="secondary" size="sm" onClick={() => actions.empty(statblock, key)}>{t('ask.empty')}</Button>
          <Button type="button" variant="secondary" size="sm" onClick={() => setTyping(true)}>{t('ask.type')}</Button>
        </div>
      </>
    );
  }
  return (
    <div ref={root} className="asi-question asi-value-card" role="group" aria-labelledby={heading}>
      <p id={heading} className="asi-value-card__field">{label}</p>
      {body}
    </div>
  );
}
