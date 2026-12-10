import React from 'react';
import { Plus } from 'lucide-react';
import { LabelTooltip } from '../../../packages/components/primitives/tooltip';

export interface AddCounterProps {
  /** What the button says and its accessible name. */
  label: string;
  /** Starts a new counter; unset when the control is unavailable. */
  onAdd?: (() => void) | undefined;
  /** Only the plus, with `label` as its accessible name and tooltip. */
  iconOnly?: boolean | undefined;
}

export function AddCounterRow({ onAdd, label, iconOnly = false }: AddCounterProps): React.JSX.Element {
  const attributes = { type: 'button', disabled: !onAdd, tabIndex: onAdd ? undefined : -1, onClick: onAdd } as const;
  if (iconOnly) {
    return (
      <LabelTooltip label={label}>
        <button {...attributes} className="atlas-sb-add-counter atlas-sb-button atlas-sb-button--quiet atlas-sb-button--icon">
          <Plus aria-hidden="true" />
        </button>
      </LabelTooltip>
    );
  }
  return (
    <button {...attributes} className="atlas-sb-add-counter atlas-sb-button atlas-sb-button--quiet atlas-sb-add-counter--grid">
      <Plus aria-hidden="true" />
      {label}
    </button>
  );
}
