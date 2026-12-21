import * as React from 'react';
import { cn } from './cn';

type ButtonVariant = 'default' | 'destructive' | 'outline' | 'secondary' | 'ghost';

type ButtonSize = 'default' | 'sm' | 'icon';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

/** A `.btn` with its variant and size classes; the styles come from `atlas-button-styles`. */
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant = 'default', size = 'default', ...props }, ref) => (
  <button className={cn('btn', `btn--${variant}`, size !== 'default' && `btn--${size}`, className)} ref={ref} {...props} />
));

Button.displayName = 'Button';
