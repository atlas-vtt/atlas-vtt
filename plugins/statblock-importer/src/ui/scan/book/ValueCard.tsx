import React, { useEffect, useId, useRef, useState } from 'react';
import { Crosshair } from 'lucide-react';
import { t } from '../../../i18n';
import type { Rect } from '../../../geometry/rect';
import type { DraftStatblock } from '../../../scanJob/book/bookDraft';
import type { ValueCheck } from '../../../textReader/teach/fixes/nextCheck';
import { Button, LabelTooltip } from '../../common/primitives';
import type { PageSize } from '../../read/placed';
import { useBookView } from './BookContext';
import { useInView } from './cardInView';
import { cardPlace } from './cardPlace';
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
  const names = value.map((item) => (isRecordValue(item) && typeof item.name === 'string' ? item.name : null));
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
  readonly size: PageSize;
  /** Where the value was read on its page; the statblock's box where nothing was. */
  readonly rect: Rect;
  /** The view was just turned to the card's page: it shows the card and `rect` (`useInView`). */
  readonly turned: boolean;
  /** The page is armed for the value (`subject.ts`). */
  readonly armed: boolean;
}

/**
 * The question about one value, by where it was read (by the statblock's box where nothing was): what
 * was read, and the answers, each for this statblock; the line after a fix says when the reading carried it further. While it stands the
 * page is armed: a drag over the right words is the fix. What a pointing could not settle asks here.
 */
export function ValueCard({ statblock, valueKey: key, check, followUp, size, rect, turned, armed }: ValueCardProps): React.JSX.Element {
  const { dispatch } = useBookView();
  const actions = useFixActions();
  const fields = useTemplateFields(statblock);
  const heading = useId();
  const root = useRef<HTMLDivElement>(null);
  const [typing, setTyping] = useState(false);
  const inView = useInView(root, `${statblock.id}\u0000${key}`, turned, rect, size);
  const label = fields.find((field) => field.key === key)?.label ?? key;
  const done = (): void => {
    setTyping(false);
    dispatch({ type: 'card', card: null });
  };
  const asking = followUp === null && !typing;

  // Enter answers Right while the card asks and no field has the keys.
  useEffect(() => {
    const doc = root.current?.ownerDocument;
    if (!asking || !doc) return undefined;
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null;
      if (event.key !== 'Enter' || target?.closest('input, textarea, [contenteditable="true"], button')) return;
      event.preventDefault();
      actions.right(statblock, key);
    };
    doc.addEventListener('keydown', onKey);
    return () => doc.removeEventListener('keydown', onKey);
  }, [asking, actions, statblock, key]);

  const point = t('fix.point');
  let body: React.ReactNode;
  if (followUp?.kind === 'outside') {
    body = (
      <>
        <p className="asi-teach-card__question">{t('fix.outside')}</p>
        <div className="asi-teach-card__answers">
          <Button type="button" variant="secondary" size="sm" onClick={() => { actions.addPart(statblock, key, followUp); done(); }}>{t('fix.addPart')}</Button>
        </div>
      </>
    );
  } else if (followUp || typing) {
    const sentence = followUp?.kind === 'bad-text' ? t('fix.badText', { text: followUp.text }) : followUp?.kind === 'no-text' ? t('fix.noText') : null;
    const initial = followUp?.kind === 'bad-text' || followUp?.kind === 'type' ? followUp.text : textOf(statblock.fields[key]);
    body = (
      <>
        {sentence && <p className="asi-teach-card__question">{sentence}</p>}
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
        <p className="asi-teach-card__question">
          {readSentence(statblock, key, check)}
          {value !== undefined && <span className="asi-value-card__value">{shortText(value)}</span>}
        </p>
        <div className="asi-teach-card__answers">
          {armed ? <span className="asi-value-card__hint">{t('ask.dragHint')}</span> : (
            <LabelTooltip label={point}>
              <Button type="button" variant="ghost" size="icon" aria-label={point} onClick={() => dispatch({ type: 'point', statblockId: statblock.id, key, turn: statblock.page })}><Crosshair aria-hidden /></Button>
            </LabelTooltip>
          )}
          <Button type="button" variant="secondary" size="sm" onClick={() => actions.right(statblock, key)}>{t('ask.right')}</Button>
          <Button type="button" variant="secondary" size="sm" onClick={() => actions.empty(statblock, key)}>{t('ask.empty')}</Button>
          <Button type="button" variant="secondary" size="sm" onClick={() => setTyping(true)}>{t('ask.type')}</Button>
        </div>
      </>
    );
  }
  const place = cardPlace(rect, size);
  return (
    // A press on the card is no pointing on the page.
    <div ref={root} className="asi-teach-card asi-value-card" role="group" aria-labelledby={heading} style={{ ...place.style, ...inView }} data-above={place.above || undefined} onPointerDown={(event) => event.stopPropagation()}>
      <p id={heading} className="asi-value-card__field">
        {label}
      </p>
      {body}
    </div>
  );
}
