import React from 'react';
import { Button, LabelTooltip } from '../../common/primitives';
import { cn } from '../../kit/cn';

type ButtonProps = React.ComponentProps<typeof Button>;

/** A button that stays in its place while it does not apply, greyed out, and says why in its tooltip. `why`: the reason; `null` while it applies. */
export function WhyButton({ why, onClick, label, className, ...props }: Omit<ButtonProps, 'disabled' | 'aria-label'> & { readonly why: string | null; /** What an icon does; none for a button that says it itself. */ readonly label?: string | undefined }): React.JSX.Element {
  const button = (
    <Button type="button" {...props} className={cn('asi-why', className)} {...(label !== undefined ? { 'aria-label': label } : {})} aria-disabled={why !== null || undefined} onClick={why === null ? onClick : undefined} />
  );
  const said = why ?? label;
  return said === undefined ? button : <LabelTooltip label={said}>{button}</LabelTooltip>;
}
