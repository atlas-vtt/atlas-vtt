import React, { useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { t } from '../../../i18n';

interface QuantityFieldProps {
  readonly name: string;
  readonly value: number;
  readonly max: number;
  readonly disabled: boolean;
  readonly onChange: (value: number) => void;
}

/** How many of an item there are: a number to type over, with − and + beside it while its row is in hand. */
export function QuantityField({ name, value, max, disabled, onChange }: QuantityFieldProps): React.JSX.Element {
  /** What is being typed; null while the field shows the number there is. */
  const [typed, setTyped] = useState<string | null>(null);

  const keep = (): void => {
    const next = typed === null || typed === '' ? value : Math.max(1, Math.min(Number(typed), max));
    setTyped(null);
    if (next !== value) onChange(next);
  };

  return (
    <span className="atlas-inventory-quantity" role="group" aria-label={t('inventory.quantityOf', { item: name })}>
      <button type="button" className="atlas-inventory-quantity__step" aria-label={t('inventory.fewer', { item: name })} disabled={disabled || value <= 1} onClick={() => onChange(value - 1)}>
        <Minus aria-hidden="true" />
      </button>
      <input
        type="text"
        inputMode="numeric"
        className="atlas-inventory-quantity__value"
        aria-label={t('inventory.quantityOf', { item: name })}
        value={typed ?? String(value)}
        disabled={disabled}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => setTyped(event.currentTarget.value.replace(/\D/g, '').slice(0, 3))}
        onBlur={keep}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
        }}
      />
      <button type="button" className="atlas-inventory-quantity__step" aria-label={t('inventory.more', { item: name })} disabled={disabled || value >= max} onClick={() => onChange(value + 1)}>
        <Plus aria-hidden="true" />
      </button>
    </span>
  );
}
