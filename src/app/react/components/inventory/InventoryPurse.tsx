import React, { useEffect, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { MAX_COIN_NAME, MAX_PURSE_ROWS, parsePurse, type PurseRow } from '../../../online/protocol/index';
import { Button } from '../../../packages/components/primitives/button';
import { t } from '../../../i18n';

interface Draft {
  readonly name: string;
  readonly amount: string;
}

const draftsOf = (purse: readonly PurseRow[]): Draft[] => purse.map(({ name, amount }) => ({ name, amount: String(amount) }));

/** The purse the drafts make: a coin without a name waits for one. Null while an amount is no whole number. */
const purseOf = (drafts: readonly Draft[]): PurseRow[] | null => parsePurse(drafts.filter(({ name }) => name.trim() !== '').map(({ name, amount }) => ({ name, amount: Number(amount === '' ? 0 : amount) })));

/** A field's width by what it says, for a browser that sizes no field by its text. */
const coinWidth = (text: string, least: number): React.CSSProperties => ({ '--atlas-coin-width': `${Math.max(least, text.length)}ch` }) as React.CSSProperties;

interface InventoryPurseProps {
  readonly purse: readonly PurseRow[];
  readonly disabled: boolean;
  readonly onChange: (purse: readonly PurseRow[]) => void;
}

/** The coins, side by side: amount and name, each typed over where it stands and kept when it is left. */
export function InventoryPurse({ purse, disabled, onChange }: InventoryPurseProps): React.JSX.Element {
  const [drafts, setDrafts] = useState(() => draftsOf(purse));
  const list = useRef<HTMLDivElement>(null);
  const focusLast = useRef(false);

  // What the player or the table changed, while nobody types here.
  useEffect(() => {
    if (list.current?.contains(list.current.ownerDocument.activeElement) !== true) setDrafts(draftsOf(purse));
  }, [purse]);

  useEffect(() => {
    if (!focusLast.current) return;
    focusLast.current = false;
    [...(list.current?.querySelectorAll<HTMLInputElement>('.atlas-inventory-coin__name') ?? [])].at(-1)?.focus();
  }, [drafts]);

  const keep = (next: readonly Draft[]): void => {
    const kept = purseOf(next);
    if (kept !== null && JSON.stringify(kept) !== JSON.stringify(purse)) onChange(kept);
  };
  const set = (index: number, change: Partial<Draft>): void => setDrafts(drafts.map((draft, at) => (at === index ? { ...draft, ...change } : draft)));
  const onEnter = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') event.currentTarget.blur();
  };

  return (
    <div
      ref={list}
      className="atlas-inventory-purse"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) keep(drafts);
      }}
    >
      {drafts.map((draft, index) => {
        const coin = draft.name.trim() || t('inventory.coin');
        return (
          <span key={index} className="atlas-inventory-coin">
            <input
              type="text" inputMode="numeric" className="atlas-inventory-coin__amount" aria-label={t('inventory.amountOf', { coin })} value={draft.amount} placeholder="0" disabled={disabled}
              style={coinWidth(draft.amount, 1)}
              onFocus={(event) => event.currentTarget.select()}
              onChange={(event) => set(index, { amount: event.currentTarget.value.replace(/\D/g, '').slice(0, 9) })} onKeyDown={onEnter}
            />
            <input
              type="text" className="atlas-inventory-coin__name" aria-label={t('inventory.coinName')} value={draft.name} placeholder={t('inventory.coin')} maxLength={MAX_COIN_NAME} disabled={disabled}
              style={coinWidth(draft.name, 4)}
              onChange={(event) => set(index, { name: event.currentTarget.value })} onKeyDown={onEnter}
            />
            {!disabled && (
              <button
                type="button" className="atlas-inventory-coin__remove" aria-label={t('inventory.removeCoin', { coin })}
                onClick={() => {
                  const next = drafts.filter((_, at) => at !== index);
                  setDrafts(next);
                  keep(next);
                }}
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
            setDrafts([...drafts, { name: '', amount: '' }]);
          }}
        >
          <Plus aria-hidden="true" />
          {t('inventory.addCoin')}
        </Button>
      )}
    </div>
  );
}
