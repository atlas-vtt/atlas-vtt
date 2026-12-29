import React from 'react';
import { Search } from 'lucide-react';
import './item-list.scss';

interface SearchFieldProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** What it searches, as its placeholder and its name. */
  readonly label: string;
  readonly disabled?: boolean;
}

/** The search over a list, its glass within the field (`item-list.scss`). */
export function SearchField({ value, onChange, label, disabled }: SearchFieldProps): React.JSX.Element {
  return (
    <label className="atlas-inventory-search">
      <Search aria-hidden="true" />
      <input type="search" value={value} placeholder={label} aria-label={label} spellCheck={false} disabled={disabled} onChange={(event) => onChange(event.currentTarget.value)} />
    </label>
  );
}
