import React from 'react';
import { cn } from '../../../../utils/cn';
import type { RollCheck } from '../../../types/diceTypes';
import { checkText } from '../dice3d/diceRollText';

export function CheckLine({ check, className }: { check: RollCheck | undefined; className?: string }): React.ReactElement | null {
  if (!check) return null;
  return <span className={cn('atlas-roll-check', className)}>{checkText(check)}</span>;
}
