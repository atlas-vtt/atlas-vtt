import React, { useContext, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from './cn';
import { cls } from './classes';
import { DialogLayer } from '../common/dialogLayer';
import { useListPlacement } from './selectListPlacement';

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  /** The heading of the run of options it belongs to; a run is the options in a row that share it. */
  group?: string;
}

/** The options in runs of one group each, in their order; a run without a group has no heading. */
function runsOf<T extends string>(options: readonly SelectOption<T>[]): { group: string | undefined; options: SelectOption<T>[] }[] {
  const runs: { group: string | undefined; options: SelectOption<T>[] }[] = [];
  for (const option of options) {
    const last = runs[runs.length - 1];
    if (last && last.group === option.group) last.options.push(option);
    else runs.push({ group: option.group, options: [option] });
  }
  return runs;
}

interface SelectProps<T extends string> {
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  /** Id of the visible label element. `aria-labelledby` keeps the name off the DOM as an attribute, so Obsidian does not turn it into a hover tooltip. */
  labelledBy: string;
  disabled?: boolean;
  /** Shown while `value` is none of the options: nothing is chosen yet. */
  placeholder?: string;
}

const STEP: Record<string, number> = { ArrowDown: 1, ArrowUp: -1 };

/**
 * Atlas's select, instead of the native popup: arrow keys move, Enter picks, Escape closes. In a dialog its list opens in
 * the dialog's layer (`DialogLayer`), over all of the dialog and cut by none of it.
 */
export function Select<T extends string>({ value, options, onChange, labelledBy, disabled = false, placeholder }: SelectProps<T>): React.JSX.Element {
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const layer = useContext(DialogLayer);
  const listId = useId();
  const selected = options.find(option => option.value === value);
  const { up, alignEnd, style } = useListPlacement(isOpen, triggerRef, listRef, layer, options.length);

  useEffect(() => {
    if (!isOpen) return;
    // With nothing chosen the first option takes the focus, so the keys are the list's.
    (listRef.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]') ?? listRef.current?.querySelector<HTMLButtonElement>('[role="option"]'))?.focus({ preventScroll: true });
    const handlePointerDown = (event: MouseEvent): void => {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !listRef.current?.contains(target)) setIsOpen(false);
    };
    const doc = rootRef.current?.ownerDocument;
    doc?.addEventListener('mousedown', handlePointerDown);
    return () => doc?.removeEventListener('mousedown', handlePointerDown);
  }, [isOpen]);

  const close = (): void => {
    setIsOpen(false);
    triggerRef.current?.focus();
  };

  const pick = (next: T): void => {
    if (next !== value) onChange(next);
    close();
  };

  const onTriggerKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === 'Escape' && isOpen) {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    const step = STEP[event.key];
    if (step === undefined) return;
    event.preventDefault();
    if (isOpen) return;
    const index = options.findIndex(option => option.value === value);
    const next = options[Math.min(options.length - 1, Math.max(0, index + step))];
    if (next) onChange(next.value);
  };

  const onListKeyDown = (event: React.KeyboardEvent): void => {
    const buttons = [...(listRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? [])];
    const current = buttons.indexOf(rootRef.current?.ownerDocument.activeElement as HTMLButtonElement);
    const step = STEP[event.key];
    if (step !== undefined) {
      event.preventDefault();
      buttons[Math.min(buttons.length - 1, Math.max(0, current + step))]?.focus();
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      buttons[event.key === 'Home' ? 0 : buttons.length - 1]?.focus();
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      if (event.key === 'Escape') event.stopPropagation();
      close();
    }
  };

  const list = isOpen && <div ref={listRef} id={listId} role="listbox" aria-labelledby={labelledBy} onKeyDown={onListKeyDown}
    className={cn(cls('select-content'), up && cls('select-content--up'), alignEnd && cls('select-content--end'))} style={style}>
    {runsOf(options).map(({ group, options: run }) => {
      const buttons = run.map(option => <button key={option.value} type="button" role="option" aria-selected={option.value === value}
        className={cn(cls('select-option'), option.value === value && cls('selected'))} onClick={() => pick(option.value)}>
        <span className={cls('select-option-text')}>{option.label}</span>
        <Check aria-hidden="true" className={cls('select-check')} />
      </button>);
      return group === undefined ? buttons : <div key={`group:${group}`} role="group" aria-label={group} className={cls('select-group')}>
        <span aria-hidden="true" className={cls('select-group-label')}>{group}</span>
        {buttons}
      </div>;
    })}
  </div>;

  return <div ref={rootRef} className={cn(cls('select'), isOpen && cls('open'))}>
    <button ref={triggerRef} type="button" role="combobox" aria-labelledby={labelledBy} aria-haspopup="listbox"
      aria-expanded={isOpen} aria-controls={isOpen ? listId : undefined} disabled={disabled}
      className={cn(cls('select-trigger'), isOpen && cls('open'))}
      onClick={() => setIsOpen(open => !open)} onKeyDown={onTriggerKeyDown}>
      <span className={cn(cls('select-value'), !selected && cls('select-placeholder'))}>{selected?.label ?? placeholder}</span>
      <ChevronDown aria-hidden="true" className={cn(cls('select-chevron'), isOpen && cls('rotated'))} />
    </button>
    {layer && list ? createPortal(list, layer) : list}
  </div>;
}
