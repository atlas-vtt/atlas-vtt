import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from './cn';
import { cls } from './classes';

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  /** The heading of the run of options it starts; an option without one after options with one stands apart below a line. */
  group?: string;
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

/** Single-choice select with Atlas styling instead of the native popup; arrow keys move, Enter picks, Escape closes. */
export function Select<T extends string>({ value, options, onChange, labelledBy, disabled = false, placeholder }: SelectProps<T>): React.JSX.Element {
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const selected = options.find(option => option.value === value);

  useEffect(() => {
    if (!isOpen) return;
    rootRef.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus();
    const handlePointerDown = (event: MouseEvent): void => {
      if (!rootRef.current?.contains(event.target as Node)) setIsOpen(false);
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
    const buttons = [...(rootRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') ?? [])];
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

  return <div ref={rootRef} className={cn(cls('select'), isOpen && cls('open'))}>
    <button ref={triggerRef} type="button" role="combobox" aria-labelledby={labelledBy} aria-haspopup="listbox"
      aria-expanded={isOpen} aria-controls={isOpen ? listId : undefined} disabled={disabled}
      className={cn(cls('select-trigger'), isOpen && cls('open'))}
      onClick={() => setIsOpen(open => !open)} onKeyDown={onTriggerKeyDown}>
      <span className={cn(cls('select-value'), !selected && cls('select-placeholder'))}>{selected?.label ?? placeholder}</span>
      <ChevronDown aria-hidden="true" className={cn(cls('select-chevron'), isOpen && cls('rotated'))} />
    </button>
    {isOpen && <div id={listId} role="listbox" aria-labelledby={labelledBy} className={cls('select-content')} onKeyDown={onListKeyDown}>
      {options.map((option, index) => <React.Fragment key={option.value}>
        {option.group !== options[index - 1]?.group && (option.group
          ? <div role="presentation" className={cls('select-group')}>{option.group}</div>
          : index > 0 && <div role="separator" className={cls('select-separator')} />)}
        <button type="button" role="option" aria-selected={option.value === value}
          className={cn(cls('select-option'), option.value === value && cls('selected'))} onClick={() => pick(option.value)}>
          <span className={cls('select-option-text')}>{option.label}</span>
          <Check aria-hidden="true" className={cls('select-check')} />
        </button>
      </React.Fragment>)}
    </div>}
  </div>;
}
