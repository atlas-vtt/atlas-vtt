import React from 'react';
import { Check, X } from 'lucide-react';
import { cls } from './classes';
import { cn } from './cn';

export interface ToggleSwitchProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'onChange'> {
  value: boolean;
  /** `s`: as tall as a small control, for a bar or a row; `xs`: one that sits in a line of text. Neither has an icon. */
  size?: 'm' | 's' | 'xs';
  onChange: () => void;
  /** Id of the visible label that names the switch. */
  labelledBy?: string;
  /** Shown but not switchable: it keeps its place and its focus, so a tooltip can say why. */
  disabled?: boolean;
}

/** A `role="switch"` that a click, Enter and Space toggle. Name it with `labelledBy`. */
export const ToggleSwitch = React.forwardRef<HTMLDivElement, ToggleSwitchProps>(({ value, size = 'm', onChange, labelledBy, disabled = false, className, onClick, onKeyDown, ...rest }, ref) => {
  const state = value ? 'on' : 'off';
  const Icon = value ? Check : X;
  return (
    <div
      {...rest}
      ref={ref}
      className={cn(cls('toggle'), size !== 'm' && cls(`toggle--${size}`), disabled && cls('toggle--disabled'), className)}
      role="switch"
      aria-checked={value}
      aria-labelledby={labelledBy}
      aria-disabled={disabled || undefined}
      tabIndex={0}
      onClick={(event) => {
        onClick?.(event);
        if (!disabled) onChange();
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        if (!disabled) onChange();
      }}
    >
      <div className={cls('toggle__switch', `toggle__switch--${state}`)}>
        <div className={cls('toggle__thumb', `toggle__thumb--${state}`)}>
          {size === 'm' && <Icon className={cls('toggle__icon')} />}
        </div>
      </div>
    </div>
  );
});
ToggleSwitch.displayName = 'ToggleSwitch';
