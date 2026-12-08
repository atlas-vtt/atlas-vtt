import React, { useRef, useState } from 'react';
import { Trash, Minus, Plus, Settings } from 'lucide-react';
import { t } from '../../../i18n';
import { LabelTooltip } from '../../../packages/components/primitives/tooltip';
import type { CounterPress, CounterRow } from '../../values/counterValues';
import { CounterConfigEditor, type CounterDetails } from './CounterConfigEditor';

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
  /** Sets a row's name and maximum. Unset: no settings are drawn. */
  configure?: ((index: number, details: CounterDetails) => void) | undefined;
  remove?: ((shown: ShownCounter, skipConfirmation: boolean) => Promise<boolean>) | undefined;
}

interface CountersGridProps {
  counters: readonly ShownCounter[];
  /** Unset: the counts are only shown, without buttons. */
  controls?: CounterControls | undefined;
  /** The control that starts a new counter, placed after the rows. */
  add?: React.ReactNode;
  /** Content placed after the counters, such as a new counter's editor. */
  editor?: React.ReactNode;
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

function CounterCell({ row, index, controls }: ShownCounter & { controls: CounterControls | undefined }): React.JSX.Element {
  const [configMode, setConfigMode] = useState(false);
  const [invalid, setInvalid] = useState({ name: false, max: false });
  const editorRef = useRef<HTMLSpanElement>(null);
  const discarding = useRef(false);

  return (
    <span className="atlas-sb-counter">
      <div className='atlas-sb-counter__header'>
        <span className="atlas-sb-counter__label">{row.name}</span>

        {configMode && controls?.remove && (
          <LabelTooltip label={t('statblock.counterRemove', { name: row.name })}>
            <button type="button" className="atlas-sb-counter__delete"
              onMouseDown={(event) => event.preventDefault()}
              onClick={(event) => void (async () => {
                discarding.current = true;
                const removed = await controls.remove?.({ row, index }, event.ctrlKey);
                discarding.current = false;
                if (removed) setConfigMode(false);
                else editorRef.current?.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
              })()}>
              <Trash aria-hidden="true" />
            </button>
          </LabelTooltip>
        )}

        {controls?.configure && (
          <button type="button" className="atlas-sb-counter__settings"
            onMouseDown={(event) => { if (configMode) event.preventDefault(); }}
            onClick={() => {
              if (configMode) editorRef.current?.querySelector<HTMLInputElement>('input:focus')?.blur();
              else { discarding.current = false; setInvalid({ name: false, max: false }); }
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
        controls?.configure && <CounterConfigEditor row={row} index={index} onCommit={controls.configure} editorRef={editorRef} discarding={discarding}
          onClose={() => setConfigMode(false)} onInvalid={setInvalid} />
      )}

      {invalid.name && <span role="alert">{t('common.valueEmpty')}</span>}
      {invalid.max && <span role="alert">{t('statblock.counterMaxInvalid')}</span>}
      {controls?.after?.({ row, index })}
    </span>
  );
}

/**
 * A Counters block's rows: a small cell each, its name over its pips (◆ left,
 * ◇ used), or over its count with − and + where it has more uses than pips fit.
 * A read-only card draws the counts alone.
 */
export function CountersGrid({ counters, controls, add, editor }: CountersGridProps): React.JSX.Element {
  return (
    <span className="atlas-sb-counters__body">
      <span className="atlas-sb-counters__cells">
        {counters.map((shown) => (
          <CounterCell key={shown.index} {...shown} controls={controls} />
        ))}
        {add}
        {editor}
      </span>
    </span>
  );
}
