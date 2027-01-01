import React from 'react';
import { ChevronLeft } from 'lucide-react';
import { Button } from '../../common/primitives';
import { useBookView } from './BookContext';

/** The head of what is open in the strip: the way back to its list, named after it, then what else its head holds, at the end. */
export function BackBar({ to, children }: { readonly to: string; readonly children?: React.ReactNode }): React.JSX.Element {
  const { dispatch } = useBookView();
  return (
    <div className="asi-back-bar">
      <Button type="button" variant="ghost" size="sm" className="asi-back-bar__back" onClick={() => dispatch({ type: 'back' })}><ChevronLeft aria-hidden />{to}</Button>
      {children}
    </div>
  );
}
