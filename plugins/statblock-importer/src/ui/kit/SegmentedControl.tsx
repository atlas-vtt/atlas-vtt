import React, { useId } from 'react';
import { Button } from './button';
import { cls } from './classes';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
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

/** A row of mutually exclusive choices, one of them active. */
export function SegmentedControl<T extends string>({ value, options, onChange, ariaLabel, disabled = false, compact = false, className }: SegmentedControlProps<T>): React.JSX.Element {
  const labelId = useId();
  const classes = [cls('segmented'), compact ? cls('segmented--compact') : '', className ?? ''].filter(Boolean).join(' ');
  return (
    <div className={classes} role="radiogroup" aria-labelledby={labelId} aria-disabled={disabled || undefined}>
      <span id={labelId} hidden>{ariaLabel}</span>
      {options.map((option) => (
        <Button
          key={option.value}
          variant="ghost"
          role="radio"
          aria-checked={option.value === value}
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
