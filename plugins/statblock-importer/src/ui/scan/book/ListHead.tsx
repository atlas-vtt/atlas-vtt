import React from 'react';

/** The head of a list's section, over its rows. */
export function ListHead({ says, top }: { readonly says: string; readonly top: number }): React.JSX.Element {
  return <h3 className="asi-list-head" style={{ transform: `translateY(${top}px)` }}>{says}</h3>;
}
