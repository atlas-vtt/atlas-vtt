import React from 'react';
import './inventory.scss';

/** A section's name, a fine rule from it to the end of the line, and there what the section offers. */
export function SectionHeading({ id, children, action }: { readonly id: string; readonly children: string; readonly action?: React.ReactNode }): React.JSX.Element {
  return (
    <div className="atlas-inventory__heading">
      <h3 id={id}>{children}</h3>
      {action}
    </div>
  );
}
