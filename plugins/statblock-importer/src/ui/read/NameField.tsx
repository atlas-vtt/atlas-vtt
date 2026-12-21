import React, { useLayoutEffect, useRef, useState } from 'react';
import { GIVEN_NAME_MAX } from '../../read/bookmarks';

/** How a name's typing ended: with a key (Enter or Escape), or by leaving the field. */
export type NamingEnd = 'key' | 'leave';

interface NameFieldProps {
  /** The name the user gave before, to type on: empty where they gave none. */
  readonly given: string;
  readonly label: string;
  readonly placeholder: string;
  /** The typing ended: with a name to keep, or `null` where it was given up. */
  readonly onNamed: (name: string | null, by: NamingEnd) => void;
}

/** A name as it is typed, where the name stands in its row: Enter or leaving the field keeps it, Escape gives it up. */
export function NameField({ given, label, placeholder, onNamed }: NameFieldProps): React.JSX.Element {
  const [text, setText] = useState(given);
  const field = useRef<HTMLInputElement>(null);
  // The field going takes the focus from it, which is no second end of the typing.
  const ended = useRef(false);
  const end = (name: string | null, by: NamingEnd): void => {
    if (ended.current) return;
    ended.current = true;
    onNamed(name, by);
  };
  // Not `autoFocus`: a field in a list that reaches past its panel must not scroll the panel to itself.
  useLayoutEffect(() => {
    field.current?.focus({ preventScroll: true });
    field.current?.select();
  }, []);
  return (
    <input
      ref={field}
      type="text"
      className="asi-book-marks__input"
      aria-label={label}
      placeholder={placeholder}
      value={text}
      maxLength={GIVEN_NAME_MAX}
      spellCheck={false}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => end(text, 'leave')}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== 'Escape') return;
        // Escape here ends the typing; it closes neither a list nor the book.
        event.preventDefault();
        event.stopPropagation();
        end(event.key === 'Enter' ? text : null, 'key');
      }}
    />
  );
}

/**
 * Keeps the focus in a row whose name was typed: a key that ended the typing leaves it on the row's own button (`row`),
 * so the next key is still the list's and the book's. `ended` hears how each typing ends.
 */
export function useFocusAfterNaming(naming: boolean): { readonly row: React.RefObject<HTMLButtonElement | null>; readonly ended: (by: NamingEnd) => void } {
  const row = useRef<HTMLButtonElement>(null);
  const byKey = useRef(false);
  useLayoutEffect(() => {
    if (naming || !byKey.current) return;
    byKey.current = false;
    row.current?.focus({ preventScroll: true });
  }, [naming]);
  return { row, ended: (by) => { byKey.current = by === 'key'; } };
}
