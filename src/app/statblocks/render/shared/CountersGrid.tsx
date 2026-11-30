import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Minus, Plus, Settings } from 'lucide-react';
import { t } from '../../../i18n';
import { LabelTooltip } from '../../../packages/components/primitives/tooltip';
import type { CounterPress, CounterRow } from '../../values/counterValues';

/** Above this many uses a cell shows its count with − and + instead of a pip per use. */
export const MAX_COUNTER_PIPS = 6;

/** A drawn row and its place in the stored list, which a change names. */
export interface ShownCounter {
  row: CounterRow;
  index: number;
}

export interface CounterControls {
  /** Presses the row at `index` of the stored list. Unset: the controls are drawn inert (the template editor). */
  use?: ((index: number, press: CounterPress) => void) | undefined;
  /** What stands under a row's uses: the statblock pane's choice of the rest that gives them back. */
  after?: ((shown: ShownCounter) => React.ReactNode) | undefined;
  /** Sets the row at `index` of the stored list to this maximum. Unset: no maximum input is drawn. */
  setMax?: ((index: number, max: number) => void) | undefined;
}

interface CountersGridProps {
  counters: readonly ShownCounter[];
  /** Unset: the counts are only shown, without buttons. */
  controls?: CounterControls | undefined;
  /** Content placed after the counters, such as a new counter's editor. */
  editor?: React.ReactNode;
}

function buttonProps(action: (() => void) | undefined): Pick<React.ButtonHTMLAttributes<HTMLButtonElement>, 'type' | 'disabled' | 'tabIndex' | 'onClick'> {
  return { type: 'button', disabled: !action, tabIndex: action ? undefined : -1, onClick: action };
}

interface CounterMaxInputProps extends ShownCounter {
  onCommit: (index: number, max: number) => void;
  onClose: () => void;
  onInvalid: () => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
}

function CounterMaxInput({ row, index, onCommit, onClose, onInvalid, inputRef }: CounterMaxInputProps): React.JSX.Element {
  const focused = useRef(false);
  const skipCommit = useRef(false);
  const [draft, setDraft] = useState(String(row.max));
  const [invalid, setInvalid] = useState(false);

  useLayoutEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!focused.current) {
      setDraft(String(row.max));
      setInvalid(false);
    }
  }, [row.max]);

  const commit = (input: HTMLInputElement): void => {
    const max = input.valueAsNumber;
    if (!input.validity.valid || !Number.isSafeInteger(max)) {
      setInvalid(true);
      onInvalid();
      return;
    }
    setInvalid(false);
    setDraft(String(max));
    if (max !== row.max) onCommit(index, max);
  };

  return (
    <label className="atlas-sb-counter__max">
      <span>{t('statblock.counterMaxLabel')}</span>
      <input
        ref={inputRef}
        type="number"
        className="atlas-sb-counter__max-input"
        required
        min={1}
        max={Number.MAX_SAFE_INTEGER}
        step={1}
        value={draft}
        aria-label={t('statblock.counterMax', { name: row.name })}
        aria-invalid={invalid || undefined}
        onFocus={() => { focused.current = true; }}
        onChange={(event) => {
          setDraft(event.currentTarget.value);
          setInvalid(!event.currentTarget.validity.valid || !Number.isSafeInteger(event.currentTarget.valueAsNumber));
        }}
        onBlur={(event) => {
          focused.current = false;
          if (!skipCommit.current) commit(event.currentTarget);
          skipCommit.current = false;
          onClose();
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            inputRef.current?.blur();
          } else if (event.key === 'Escape') {
            event.preventDefault();
            skipCommit.current = true;
            setDraft(String(row.max));
            setInvalid(false);
            inputRef.current?.blur();
          }
        }}
      />
    </label>
  );
}

function Pips({ row, index, controls }: ShownCounter & { controls: CounterControls | undefined }): React.JSX.Element {
  const left = row.max - row.used;
  const look = (position: number): string => `atlas-sb-counter__pip${position < left ? ' is-left' : ''}`;
  if (!controls) {
    return (
      <span className="atlas-sb-counter__pips" role="img" aria-label={t('statblock.counterLeft', { name: row.name, n: left, max: row.max })}>
        {Array.from({ length: row.max }, (_, position) => <span key={position} className={look(position)} />)}
      </span>
    );
  }
  const { use } = controls;
  return (
    <span className="atlas-sb-counter__pips" role="group" aria-label={row.name}>
      {Array.from({ length: row.max }, (_, position) => (
        <button key={position} className="atlas-sb-counter__pip-button" aria-pressed={position < left}
          aria-label={t('statblock.pip', { label: row.name, n: position + 1, max: row.max })}
          {...buttonProps(use && (() => use(index, { pip: position })))}>
          <span className={look(position)} />
        </button>
      ))}
    </span>
  );
}

function Count({ row, index, controls }: ShownCounter & { controls: CounterControls | undefined }): React.JSX.Element {
  const left = row.max - row.used;
  const text = <span className="atlas-sb-counter__count">{left} / {row.max}</span>;
  if (!controls) return text;
  const { use } = controls;
  return (
    <span className="atlas-sb-counter__stepper">
      <LabelTooltip label={t('statblock.decrease', { label: row.name })}>
        <button className="atlas-sb-counter__step" {...buttonProps(use && left > 0 ? () => use(index, { step: -1 }) : undefined)}>
          <Minus aria-hidden="true" />
        </button>
      </LabelTooltip>
      {text}
      <LabelTooltip label={t('statblock.increase', { label: row.name })}>
        <button className="atlas-sb-counter__step" {...buttonProps(use && row.used > 0 ? () => use(index, { step: 1 }) : undefined)}>
          <Plus aria-hidden="true" />
        </button>
      </LabelTooltip>
    </span>
  );
}

function CounterCell({ row, index, controls }: ShownCounter & { controls: CounterControls | undefined }): React.JSX.Element {
  const [configMode, setConfigMode] = useState(false);
  const [invalidMax, setInvalidMax] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <span className="atlas-sb-counter">
      <div className='atlas-sb-counter__header'>
        <span className="atlas-sb-counter__name">{row.name}</span>
        {controls?.setMax && (
          <button type="button" className="atlas-sb-counter__settings"
            onMouseDown={(event) => { if (configMode) event.preventDefault(); }}
            onClick={() => {
              if (configMode) inputRef.current?.blur();
              else setInvalidMax(false);
              setConfigMode(!configMode);
            }}>
            <Settings />
          </button>
        )}
      </div>

      {!configMode ? (
        row.max > MAX_COUNTER_PIPS
          ? <Count row={row} index={index} controls={controls} />
          : <Pips row={row} index={index} controls={controls} />
      ) : (
        controls?.setMax && <CounterMaxInput row={row} index={index} onCommit={controls.setMax} inputRef={inputRef}
          onClose={() => setConfigMode(false)} onInvalid={() => setInvalidMax(true)} />
      )}

      {invalidMax && <span role="alert">{t('statblock.counterMaxInvalid')}</span>}
      {controls?.after?.({ row, index })}
    </span>
  );
}

/**
 * A Counters block's rows: a small cell each, its name over its pips (◆ left,
 * ◇ used), or over its count with − and + where it has more uses than pips fit.
 * A read-only card draws the counts alone.
 */
export function CountersGrid({ counters, controls, editor }: CountersGridProps): React.JSX.Element {
  return (
    <span className="atlas-sb-counters__body">
      <span className="atlas-sb-counters__cells">
        {counters.map((shown) => (
          <CounterCell key={shown.index} {...shown} controls={controls} />
        ))}
        {editor}
      </span>
    </span>
  );
}
