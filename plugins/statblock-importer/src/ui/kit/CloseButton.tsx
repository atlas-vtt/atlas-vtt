import * as React from 'react';
import { X } from 'lucide-react';
import { t } from '../../i18n';
import { Button, type ButtonProps } from './button';
import { cls } from './classes';
import { cn } from './cn';
import { LabelTooltip } from './tooltip';

export type CloseButtonProps = Omit<ButtonProps, 'variant' | 'size' | 'children'>;

/**
 * The close control of a panel: it belongs at the end of a header styled with `atlas-close-header`,
 * in a panel whose radius is set with `atlas-panel-radius`, so its corner runs concentric with the panel's.
 */
export const CloseButton = React.forwardRef<HTMLButtonElement, CloseButtonProps>(
  ({ className, 'aria-label': ariaLabel = t('kit.close'), title, ...props }, ref) => (
    <LabelTooltip label={title ?? ariaLabel}>
      <Button ref={ref} type="button" variant="ghost" size="icon" aria-label={ariaLabel} className={cn(cls('close-btn'), className)} {...props}>
        <X />
      </Button>
    </LabelTooltip>
  ),
);

CloseButton.displayName = 'CloseButton';
