import React from 'react';
import { Plus, X } from 'lucide-react';
import type { FieldValue, TemplateField } from '../../../atlasModel/statblocks/model/templateTypes';
import { t } from '../../../i18n';
import { Button, LabelTooltip } from '../../common/primitives';
import { entryKeys, isRecordValue, numberOrText, pairRows, pairsValue, plainText, type PairRow } from './fieldValues';
import { LooseText } from './LooseText';

/** Editors of values with parts: scores by slot, named entries, and keys with their values. */

interface PartsProps {
  readonly value: FieldValue | undefined;
  readonly field: TemplateField | null;
  readonly label: string;
  readonly onChange: (value: FieldValue) => void;
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }): React.JSX.Element {
  return (
    <LabelTooltip label={label}>
      <Button type="button" variant="ghost" size="icon" className="asi-book-field__icon" aria-label={label} onClick={onClick}><X aria-hidden /></Button>
    </LabelTooltip>
  );
}

function AddButton({ label, onClick }: { label: string; onClick: () => void }): React.JSX.Element {
  return <Button type="button" variant="ghost" size="sm" className="asi-book-field__add" onClick={onClick}><Plus aria-hidden />{label}</Button>;
}

/** One small field per slot, under the slot's label. */
export function ScoresInput({ value, field, label, onChange }: PartsProps): React.JSX.Element {
  const scores = Array.isArray(value) ? value : [];
  const slots = field?.slots ?? scores.map((_, index) => String(index + 1));
  const count = Math.max(slots.length, scores.length);
  return (
    <div className="asi-book-scores">
      {Array.from({ length: count }, (_, index) => {
        const slot = slots[index] ?? String(index + 1);
        return (
          <label key={index} className="asi-book-scores__slot">
            <span className="asi-book-scores__label">{slot}</span>
            <LooseText
              value={scores[index] ?? null}
              parse={numberOrText}
              numeric
              label={`${label}: ${slot}`}
              onChange={(next) => onChange(Array.from({ length: count }, (__, at) => (at === index ? next : scores[at] ?? null)))}
            />
          </label>
        );
      })}
    </div>
  );
}

/** An action, a trait…: its name and its text, each entry removable, and a new one at the end. */
export function EntriesInput({ value, field, label, onChange }: PartsProps): React.JSX.Element {
  const entries = Array.isArray(value) ? value.filter(isRecordValue) : [];
  const keys = entryKeys(field?.entry);
  const set = (index: number, key: string, next: FieldValue): void => onChange(entries.map((entry, at) => (at === index ? { ...entry, [key]: next } : entry)));
  return (
    <div className="asi-book-entries">
      {entries.map((entry, index) => (
        <div key={index} className="asi-book-entry">
          <div className="asi-book-entry__head">
            <LooseText value={entry[keys.name]} parse={plainText} label={`${label}: ${t('book.entry.name')}`} className="asi-book-entry__name" onChange={(next) => set(index, keys.name, next)} />
            <RemoveButton label={t('book.entry.remove')} onClick={() => onChange(entries.filter((_, at) => at !== index))} />
          </div>
          <LooseText value={entry[keys.text]} parse={plainText} multiline label={`${label}: ${t('book.entry.text')}`} onChange={(next) => set(index, keys.text, next)} />
        </div>
      ))}
      <AddButton label={t('book.entry.add')} onClick={() => onChange([...entries, { [keys.name]: '', [keys.text]: '' }])} />
    </div>
  );
}

/** Keys with their values ("constitution +6"), in the shape the value had. */
export function PairsInput({ value, label, onChange }: PartsProps): React.JSX.Element {
  const rows = pairRows(value);
  const set = (next: readonly PairRow[]): void => onChange(pairsValue(next, value));
  return (
    <div className="asi-book-pairs">
      {rows.map((row, index) => (
        <div key={index} className="asi-book-pair">
          <LooseText value={row.key} parse={plainText} label={`${label}: ${t('book.pair.key')}`} onChange={(next) => set(rows.map((own, at) => (at === index ? { key: typeof next === 'string' ? next : '', value: own.value } : own)))} />
          <LooseText value={row.value} parse={numberOrText} numeric label={`${label}: ${t('book.pair.value')}`} className="asi-book-pair__value" onChange={(next) => set(rows.map((own, at) => (at === index ? { key: own.key, value: next } : own)))} />
          <RemoveButton label={t('book.pair.remove')} onClick={() => set(rows.filter((_, at) => at !== index))} />
        </div>
      ))}
      <AddButton label={t('book.pair.add')} onClick={() => set([...rows, { key: '', value: null }])} />
    </div>
  );
}
