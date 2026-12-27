import React, { useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { parseAmount } from '../../../online/protocol/index';
import { t } from '../../../i18n';

interface QuantityFieldProps {
  readonly name: string;
  readonly value: number;
  readonly max: number;
  readonly disabled: boolean;
  /** Told of every number as it is typed, not once the field is left. */
  readonly live?: boolean;
  /** How many more there are to be, or fewer below 0. */
  readonly onChange: (change: number) => void;
}

/** How many of an item there are: a number to type over, with − and + beside it while its row is in hand. */
export function QuantityField({ name, value, max, disabled, live = false, onChange }: QuantityFieldProps): React.JSX.Element {
  /** What is being typed, over the number the field showed; null while it shows the number there is. */
  const [edit, setEdit] = useState<{ readonly shown: number; readonly text: string } | null>(null);

  const type = (text: string): void => {
    const next = live ? Math.max(1, Math.min(parseAmount(text) ?? value, max)) : value;
    setEdit({ shown: live ? next : edit?.shown ?? value, text });
    if (next !== value) onChange(next - value);
  };
  const keep = (): void => {
    setEdit(null);
    const typed = edit === null || edit.text.trim() === '' ? null : parseAmount(edit.text);
    // A change against what the field showed, as a purse's is: copies that came or went meanwhile stay so.
    if (edit === null || typed === null) return;
    const next = Math.max(1, Math.min(value + typed - edit.shown, max));
    if (next !== value) onChange(next - value);
  };

  return (
    <span className="atlas-inventory-quantity" role="group" aria-label={t('inventory.quantityOf', { item: name })}>
      <button type="button" className="atlas-inventory-quantity__step" aria-label={t('inventory.fewer', { item: name })} disabled={disabled || value <= 1} onClick={() => onChange(-1)}>
        <Minus aria-hidden="true" />
      </button>
      <input
        type="text"
        inputMode="numeric"
        className="atlas-inventory-quantity__value"
        aria-label={t('inventory.quantityOf', { item: name })}
        value={edit?.text ?? String(value)}
        maxLength={5}
        disabled={disabled}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => type(event.currentTarget.value)}
        onBlur={keep}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
        }}
      />
      <button type="button" className="atlas-inventory-quantity__step" aria-label={t('inventory.more', { item: name })} disabled={disabled || value >= max} onClick={() => onChange(1)}>
        <Plus aria-hidden="true" />
      </button>
    </span>
  );
}
