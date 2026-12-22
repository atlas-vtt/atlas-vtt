import React, { useEffect, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { MAX_COIN_NAME, MAX_PURSE_ROWS, parseAmount, parsePurse, samePurse, type PurseRow } from '../../../online/protocol/index';
import { Button } from '../../../packages/components/primitives/button';
import { t } from '../../../i18n';

interface Draft {
  readonly name: string;
  readonly amount: string;
}

/** A purse being edited: what its fields showed when that began, and what they say now. */
interface Edit {
  readonly shown: readonly PurseRow[];
  readonly drafts: readonly Draft[];
}

const draftsOf = (purse: readonly PurseRow[]): Draft[] => purse.map(({ name, amount }) => ({ name, amount: String(amount) }));
const isNamed = ({ name }: Draft): boolean => name.trim() !== '';

/** The purse the drafts make: a coin without a name waits for one. Null while an amount is no whole number. */
const purseOf = (drafts: readonly Draft[]): PurseRow[] | null => parsePurse(drafts.filter(isNamed).map(({ name, amount }) => ({ name, amount: parseAmount(amount) ?? Number.NaN })));

/** A field's width by what it says, for a browser that sizes no field by its text. */
const coinWidth = (text: string, least: number): React.CSSProperties => ({ '--atlas-coin-width': `${Math.max(least, text.length)}ch` }) as React.CSSProperties;

interface InventoryPurseProps {
  readonly purse: readonly PurseRow[];
  readonly disabled: boolean;
  /** The fields were changed from what they showed to what they say. */
  readonly onChange: (shown: readonly PurseRow[], typed: readonly PurseRow[]) => void;
}

/**
 * The coins, side by side: amount and name, each typed over where it stands and kept when it is left.
 * They show the purse as it is until one is written in; an amount that is no whole number is marked,
 * and nothing is kept until it is one.
 */
export function InventoryPurse({ purse, disabled, onChange }: InventoryPurseProps): React.JSX.Element {
  const [edit, setEdit] = useState<Edit | null>(null);
  /** The coins left without a name, which wait for one after the purse's own. */
  const [unnamed, setUnnamed] = useState<readonly Draft[]>([]);
  const list = useRef<HTMLDivElement>(null);
  const focusLast = useRef(false);
  const drafts = edit?.drafts ?? [...draftsOf(purse), ...unnamed];

  useEffect(() => {
    if (!focusLast.current) return;
    focusLast.current = false;
    [...(list.current?.querySelectorAll<HTMLInputElement>('.atlas-inventory-coin__name') ?? [])].at(-1)?.focus();
  }, [edit]);

  const write = (next: readonly Draft[]): Edit => {
    const begun: Edit = { shown: edit?.shown ?? purse, drafts: next };
    setEdit(begun);
    return begun;
  };
  const keep = (written: Edit | null): void => {
    const typed = written === null ? null : purseOf(written.drafts);
    if (written === null || typed === null) return;
    setEdit(null);
    setUnnamed(written.drafts.filter((draft) => !isNamed(draft) && draft.amount.trim() !== ''));
    if (!samePurse(typed, written.shown)) onChange(written.shown, typed);
  };
  const set = (index: number, change: Partial<Draft>): void => void write(drafts.map((draft, at) => (at === index ? { ...draft, ...change } : draft)));
  const onEnter = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') event.currentTarget.blur();
  };

  return (
    <div
      ref={list}
      className="atlas-inventory-purse"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) keep(edit);
      }}
    >
      {drafts.map((draft, index) => {
        const coin = draft.name.trim() || t('inventory.coin');
        return (
          <span key={index} className="atlas-inventory-coin">
            <input
              type="text" inputMode="numeric" className="atlas-inventory-coin__amount" aria-label={t('inventory.amountOf', { coin })} value={draft.amount} placeholder="0" disabled={disabled}
              style={coinWidth(draft.amount, 1)}
              maxLength={13} aria-invalid={parseAmount(draft.amount) === null || undefined}
              onFocus={(event) => event.currentTarget.select()}
              onChange={(event) => set(index, { amount: event.currentTarget.value })} onKeyDown={onEnter}
            />
            <input
              type="text" className="atlas-inventory-coin__name" aria-label={t('inventory.coinName')} value={draft.name} placeholder={t('inventory.coin')} maxLength={MAX_COIN_NAME} disabled={disabled}
              style={coinWidth(draft.name, 4)}
              onChange={(event) => set(index, { name: event.currentTarget.value })} onKeyDown={onEnter}
            />
            {!disabled && (
              <button
                type="button" className="atlas-inventory-coin__remove" aria-label={t('inventory.removeCoin', { coin })}
                onClick={() => keep(write(drafts.filter((_, at) => at !== index)))}
              >
                <X aria-hidden="true" />
              </button>
            )}
          </span>
        );
      })}
      {!disabled && drafts.length < MAX_PURSE_ROWS && (
        <Button
          variant="ghost" size="sm" className="atlas-inventory-purse__add"
          onClick={() => {
            focusLast.current = true;
            write([...drafts, { name: '', amount: '' }]);
          }}
        >
          <Plus aria-hidden="true" />
          {t('inventory.addCoin')}
        </Button>
      )}
    </div>
  );
}
