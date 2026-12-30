import React, { useState } from 'react';
import type { FieldValue } from '../../../atlasModel/statblocks/model/templateTypes';
import { sameValue } from '../../../scanJob/book/fieldChanges';
import { writerOf } from '../../../scanJob/bookText';
import { asWritten, textOf } from './fieldValues';

interface LooseTextProps {
  readonly value: FieldValue | undefined;
  /** The value a text stands for. */
  readonly parse: (text: string) => FieldValue;
  readonly onChange: (value: FieldValue) => void;
  readonly multiline?: boolean;
  readonly label: string;
  readonly id?: string;
  readonly className?: string;
  readonly numeric?: boolean;
  /** Without the box of a field: `className` alone gives its look. */
  readonly bare?: boolean;
  readonly placeholder?: string;
  readonly onFocus?: () => void;
  readonly onBlur?: () => void;
  /** Keys the field's owner ends the typing with; the field itself uses none. */
  readonly onKeyDown?: (event: React.KeyboardEvent<HTMLElement>) => void;
}

/**
 * A field whose text is the user's while they type: a value is handed on with every key, but the
 * text is not written back from it ("a," stays "a," though the list it stands for is "a"). A value
 * changed from outside (a reset) brings its own text. The field shows what the statblock will read, and what is typed is
 * read so; only a value with Markdown of the user's own, from its note or Atlas's sheet, is edited as it is written.
 */
export function LooseText({ value, parse, onChange, multiline = false, label, id, className, numeric = false, bare = false, placeholder, onFocus, onBlur, onKeyDown }: LooseTextProps): React.JSX.Element {
  const shown = (): { text: string; value: FieldValue | undefined; write: ReturnType<typeof writerOf> } => {
    const write = writerOf(value ?? null);
    return { text: write ? textOf(value) : asWritten(value), value, write };
  };
  const [own, setOwn] = useState(shown);
  const held = (text: string): FieldValue => own.write?.(parse(text)) ?? parse(text);
  if (own.value !== value) setOwn(sameValue(held(own.text), value) ? { ...own, value } : shown());
  const change = (text: string): void => {
    const next = held(text);
    setOwn({ ...own, text, value: next });
    onChange(next);
  };
  const box = bare ? '' : 'asi-input asi-book-input';
  const shared = { id, className: [box, className].filter(Boolean).join(' '), 'aria-label': label, value: own.text, spellCheck: false, placeholder, onFocus, onBlur, onKeyDown };
  if (multiline) return <textarea {...shared} rows={2} onChange={(event) => change(event.target.value)} />;
  return <input {...shared} type="text" inputMode={numeric ? 'decimal' : undefined} onChange={(event) => change(event.target.value)} />;
}
