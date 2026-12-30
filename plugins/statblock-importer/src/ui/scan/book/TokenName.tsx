import React, { useEffect, useRef } from 'react';
import { t } from '../../../i18n';
import type { DraftToken } from '../../../scanJob/book/bookDraft';
import type { FieldValue } from '../../../atlasModel/statblocks/model/templateTypes';
import { LooseText } from './LooseText';

/** A name is one line, however it is wrapped or pasted. */
const oneLine = (text: string): FieldValue => text.replace(/\s*[\r\n]+\s*/g, ' ');

interface TokenNameProps {
  readonly token: DraftToken;
  readonly className: string;
  readonly onRename: (id: string, name: string, statblock?: string) => void;
  readonly onNaming?: (id: string | null) => void;
  /** Enter kept what was typed, or Escape gave it up: where the focus goes from there is the owner's. */
  readonly onDone: () => void;
}

/** A token's name, typed where it stands: Enter keeps it, Escape puts back the one the field had when the typing began. */
export function TokenName({ token, className, onRename, onNaming, onDone }: TokenNameProps): React.JSX.Element {
  // The name is kept with every key.
  const before = useRef(token);
  const typing = useRef(false);
  const told = useRef(onNaming);
  told.current = onNaming;
  // Scrolled out of the grid it goes without a word: the typing has ended all the same.
  useEffect(() => () => { if (typing.current) told.current?.(null); }, []);
  const rename = (name: string, statblock?: string): void => onRename(token.id, name, statblock);
  return (
    <LooseText
      bare
      multiline
      value={token.name}
      parse={oneLine}
      label={t('book.token.name')}
      placeholder={t('book.token.unnamed')}
      className={className}
      onChange={(name) => rename(typeof name === 'string' ? name : '')}
      onFocus={() => {
        before.current = token;
        typing.current = true;
        onNaming?.(token.id);
      }}
      onBlur={() => {
        typing.current = false;
        onNaming?.(null);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== 'Escape') return;
        // Escape here gives the typing up; it closes no book.
        event.preventDefault();
        event.stopPropagation();
        if (event.key === 'Escape') rename(before.current.name, before.current.statblock);
        onDone();
      }}
    />
  );
}
