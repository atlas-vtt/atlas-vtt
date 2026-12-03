import React from 'react';
import { cn } from '../../../../utils/cn';
import type { RollCheck } from '../../../types/diceTypes';
import { checkText } from './diceRollText';

/**
 * How a check went, under the roll: the outcome in words, never by a tint alone, so a pass and a
 * fail look alike but for what they say. Nothing on a roll that is no check.
 */
export function CheckLine({ check, className }: { check: RollCheck | undefined; className?: string }): React.ReactElement | null {
  if (!check) return null;
  return <span className={cn('atlas-roll-check', className)}>{checkText(check)}</span>;
}
