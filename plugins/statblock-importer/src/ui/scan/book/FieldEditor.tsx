import React, { useId } from 'react';
import { Crosshair, RotateCcw } from 'lucide-react';
import { useBookView } from './BookContext';
import type { FieldValue } from '../../../atlasModel/statblocks/model/templateTypes';
import { t } from '../../../i18n';
import type { DraftStatblock } from '../../../scanJob/book/bookDraft';
import { Button, LabelTooltip } from '../../common/primitives';
import { useExtraction } from '../useExtraction';
import { sameValue } from '../../../scanJob/book/fieldChanges';
import { editorFor, jsonOrText, numberOrText, plainText, wordList, type ListedField } from './fieldValues';
import { LooseText } from './LooseText';
import { EntriesInput, PairsInput, ScoresInput } from './StructuredInputs';

/**
 * One value of a statblock in the strip: its label, a mark and a reset while it differs from what
 * was read, the way to point at its words on the page, and the editor its shape takes. Every change
 * goes to the draft at once.
 */
export function FieldEditor({ statblock, listed }: { statblock: DraftStatblock; listed: ListedField }): React.JSX.Element {
  const extraction = useExtraction();
  const id = useId();
  const { key, label, field } = listed;
  const value = statblock.fields[key];
  const changed = !sameValue(value, statblock.read[key]);
  const change = (next: FieldValue): void => extraction.book.edit({ type: 'setField', id: statblock.id, key, value: next });
  // By the value as read, so an editor never changes under the user's typing.
  const kind = editorFor(field?.type ?? null, statblock.read[key]);
  const single = kind !== 'scores' && kind !== 'entries' && kind !== 'pairs';
  const reset = t('book.field.reset', { label });
  const point = t('fix.point');
  const { dispatch } = useBookView();
  return (
    <div className="asi-book-field" data-changed={changed || undefined}>
      <div className="asi-book-field__head">
        {single ? <label className="asi-book-field__label" htmlFor={id}>{label}</label> : <span className="asi-book-field__label">{label}</span>}
        {changed && <span className="asi-book-field__changed">{t('book.field.changed')}</span>}
        <LabelTooltip label={point}>
          <Button type="button" variant="ghost" size="icon" className="asi-book-field__icon asi-book-field__point" aria-label={point} onClick={() => dispatch({ type: 'point', statblockId: statblock.id, key, turn: statblock.page })}>
            <Crosshair aria-hidden />
          </Button>
        </LabelTooltip>
        {changed && (
          <LabelTooltip label={reset}>
            <Button type="button" variant="ghost" size="icon" className="asi-book-field__icon" aria-label={reset} onClick={() => extraction.book.edit({ type: 'resetField', id: statblock.id, key })}>
              <RotateCcw aria-hidden />
            </Button>
          </LabelTooltip>
        )}
      </div>
      {kind === 'scores' && <ScoresInput value={value} field={field} label={label} onChange={change} />}
      {kind === 'entries' && <EntriesInput value={value} field={field} label={label} onChange={change} />}
      {kind === 'pairs' && <PairsInput value={value} field={field} label={label} onChange={change} />}
      {kind === 'number' && <LooseText id={id} value={value} parse={numberOrText} numeric label={label} onChange={change} />}
      {kind === 'list' && <LooseText id={id} value={value} parse={wordList} label={label} onChange={change} />}
      {kind === 'text' && <LooseText id={id} value={value} parse={plainText} label={label} onChange={change} />}
      {kind === 'paragraphs' && <LooseText id={id} value={value} parse={plainText} multiline label={label} onChange={change} />}
      {kind === 'json' && <LooseText id={id} value={value} parse={jsonOrText} multiline label={label} onChange={change} />}
    </div>
  );
}
