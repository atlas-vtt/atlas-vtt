import React, { useMemo } from 'react';
import { matchedParts } from '../../read/sideSearch';

/** `text` with the pieces a search's `words` are found in set in a heavier weight: no colour, no box. */
export function MatchedText({ text, words }: { text: string; words: readonly string[] }): React.JSX.Element {
  const parts = useMemo(() => matchedParts(text, words), [text, words]);
  return <>{parts.map((part, at) => (part.matched ? <span key={at} className="asi-side-match">{part.text}</span> : <React.Fragment key={at}>{part.text}</React.Fragment>))}</>;
}
