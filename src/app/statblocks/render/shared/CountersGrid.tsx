import React from 'react';
import { Minus, Plus } from 'lucide-react';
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
}

interface CountersGridProps {
  counters: readonly ShownCounter[];
  /** Unset: the counts are only shown, without buttons. */
  controls?: CounterControls | undefined;
}

function buttonProps(action: (() => void) | undefined): Pick<React.ButtonHTMLAttributes<HTMLButtonElement>, 'type' | 'disabled' | 'tabIndex' | 'onClick'> {
  return { type: 'button', disabled: !action, tabIndex: action ? undefined : -1, onClick: action };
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

/** A row's uses: a pip each, or its count with − and + where it has more than pips fit. */
export function CounterMarks(props: ShownCounter & { controls: CounterControls | undefined }): React.JSX.Element {
  return props.row.max > MAX_COUNTER_PIPS ? <Count {...props} /> : <Pips {...props} />;
}

/**
 * A Counters block's rows: a small cell each, its name over its pips (◆ left,
 * ◇ used), or over its count with − and + where it has more uses than pips fit.
 * A read-only card draws the counts alone.
 */
export function CountersGrid({ counters, controls }: CountersGridProps): React.JSX.Element {
  return (
    <span className="atlas-sb-counters__body">
      <span className="atlas-sb-counters__cells">
        {counters.map((shown) => (
          <span key={shown.index} className="atlas-sb-counter">
            <span className="atlas-sb-counter__name">{shown.row.name}</span>
            <CounterMarks {...shown} controls={controls} />
            {controls?.after?.(shown)}
          </span>
        ))}
      </span>
    </span>
  );
}
