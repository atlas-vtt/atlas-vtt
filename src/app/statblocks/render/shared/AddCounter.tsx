import React from 'react';
import { Plus } from 'lucide-react';
import { LabelTooltip } from '../../../packages/components/primitives/tooltip';

export interface AddCounterProps {
  /** Accessible name and tooltip for the button. */
  label: string;
  /** Starts a new counter; unset when the control is unavailable. */
  onAdd?: (() => void) | undefined;
}

export function AddCounterRow({ onAdd, label }: AddCounterProps): React.JSX.Element {
  const attributes = { type: 'button', disabled: !onAdd, tabIndex: onAdd ? undefined : -1, onClick: onAdd } as const;
  return (
    <LabelTooltip label={label}>
      <button {...attributes} className="atlas-sb-add-entry atlas-sb-add-entry--icon">
        <Plus aria-hidden="true" />
      </button>
    </LabelTooltip>
  );
}
