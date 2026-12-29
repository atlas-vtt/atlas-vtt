import React, { useEffect, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Button } from '../../../packages/components/primitives/button';
import { MAX_COIN_NAME, MAX_PURSE_ROWS, parseAmount, parsePurse, samePurse, type PurseRow } from '../../../online/protocol/index';
import { t } from '../../../i18n';
import { CoinIcon } from '../CoinIcon';
import { SectionHeading } from './SectionHeading';
import './inventory-purse.scss';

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

/** The metals coins are struck in, as their names begin in the languages Atlas speaks: such a coin has its colour. */
const METALS = [['platinum', /^(platin|платин|铂|白金)/i], ['gold', /^(gold|or\b|oro|ouro|зол|金)/i], ['silver', /^(silver|silber|argent|plata|prata|сереб|银)/i], ['copper', /^(copper|kupfer|cuivre|cobre|rame|мед|铜)/i]] as const;
const metalOf = (name: string): string | undefined => METALS.find(([, word]) => word.test(name.trim()))?.[0];

interface InventoryPurseProps {
  readonly headingId: string;
  readonly purse: readonly PurseRow[];
  readonly disabled: boolean;
  /** The fields were changed from what they showed to what they say. */
  readonly onChange: (shown: readonly PurseRow[], typed: readonly PurseRow[]) => void;
}

/**
 * The coins, a tile each: name and amount, each typed over where it stands and kept when it is left.
 * They show the purse as it is until one is written in; an amount that is no whole number is marked,
 * and nothing is kept until it is one.
 */
export function InventoryPurse({ headingId, purse, disabled, onChange }: InventoryPurseProps): React.JSX.Element {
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

  const add = !disabled && (
    <Button
      variant="ghost" size="sm" className="atlas-inventory-purse__add" disabled={drafts.length >= MAX_PURSE_ROWS}
      onClick={() => {
        focusLast.current = true;
        write([...drafts, { name: '', amount: '' }]);
      }}
    >
      <Plus aria-hidden="true" />
      {t('inventory.addCoin')}
    </Button>
  );

  return (
    <div
      ref={list}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) keep(edit);
      }}
    >
      <SectionHeading id={headingId} action={add}>{t('inventory.purse')}</SectionHeading>
      <div className="atlas-inventory-purse">
        {drafts.map((draft, index) => {
          const coin = draft.name.trim() || t('inventory.coin');
          return (
            <span key={index} className="atlas-inventory-coin" data-metal={metalOf(draft.name)}>
              <CoinIcon className="atlas-inventory-coin__sign" />
              <input
                type="text" className="atlas-inventory-coin__name" aria-label={t('inventory.coinName')} value={draft.name} placeholder={t('inventory.coin')} maxLength={MAX_COIN_NAME} disabled={disabled}
                onChange={(event) => set(index, { name: event.currentTarget.value })} onKeyDown={onEnter}
              />
              <input
                type="text" inputMode="numeric" className="atlas-inventory-coin__amount" aria-label={t('inventory.amountOf', { coin })} value={draft.amount} placeholder="0" disabled={disabled}
                maxLength={13} aria-invalid={parseAmount(draft.amount) === null || undefined}
                onFocus={(event) => event.currentTarget.select()}
                onChange={(event) => set(index, { amount: event.currentTarget.value })} onKeyDown={onEnter}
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
      </div>
    </div>
  );
}
