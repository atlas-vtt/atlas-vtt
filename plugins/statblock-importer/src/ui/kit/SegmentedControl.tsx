import React, { useId, useRef } from 'react';
import { Button } from './button';
import { cls } from './classes';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  /** Names the option for assistive technology where its label is a sign rather than words. */
  spoken?: string;
}

interface SegmentedControlProps<T extends string> {
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  /** Names the choice for assistive technology, without the hover tooltip Obsidian adds for `aria-label`. */
  ariaLabel: string;
  /** Shown, but not to be chosen from right now. */
  disabled?: boolean;
  /** As tall as a control, for a bar; otherwise its options are as tall as buttons, as Atlas's are. */
  compact?: boolean;
  className?: string;
}

const STEPS: Readonly<Record<string, number>> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/** A row of mutually exclusive choices, one of them active, navigable by arrow keys, Home and End. */
export function SegmentedControl<T extends string>({ value, options, onChange, ariaLabel, disabled = false, compact = false, className }: SegmentedControlProps<T>): React.JSX.Element {
  const labelId = useId();
  const ref = useRef<HTMLDivElement>(null);
  const activeIndex = Math.max(0, options.findIndex((option) => option.value === value));
  const classes = [cls('segmented'), compact ? cls('segmented--compact') : '', className ?? ''].filter(Boolean).join(' ');

  const onKeyDown = (event: React.KeyboardEvent): void => {
    const step = STEPS[event.key];
    if (disabled || (step === undefined && event.key !== 'Home' && event.key !== 'End')) return;
    const radios = [...(ref.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? [])];
    const at = radios.indexOf(event.target as HTMLButtonElement);
    if (at < 0 || radios.length === 0) return;
    event.preventDefault();
    event.stopPropagation();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? radios.length - 1 : (at + (step ?? 0) + radios.length) % radios.length;
    radios[next]?.focus({ preventScroll: true });
    const option = options[next];
    if (option && option.value !== value) onChange(option.value);
  };

  return (
    <div ref={ref} className={classes} role="radiogroup" aria-labelledby={labelId} aria-disabled={disabled || undefined} onKeyDown={onKeyDown}>
      <span id={labelId} hidden>{ariaLabel}</span>
      {options.map((option, index) => (
        <Button
          key={option.value}
          variant="ghost"
          role="radio"
          aria-checked={option.value === value}
          aria-label={option.spoken}
          tabIndex={index === activeIndex ? 0 : -1}
          disabled={disabled}
          className={`${cls('segmented__option')}${option.value === value ? ` ${cls('active')}` : ''}`}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </Button>
      ))}
    </div>
  );
}
