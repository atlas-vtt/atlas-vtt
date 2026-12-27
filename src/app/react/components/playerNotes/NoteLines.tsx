import React from 'react';
import { Square, SquareCheck } from 'lucide-react';
import type { NoteLine, NotePiece } from '../../../campaigns/playerNotes/noteText';
import { foundParts } from '../../../campaigns/playerNotes/noteSearch';

/** A text with what the search finds in it marked. */
export function Found({ text, query }: { readonly text: string; readonly query: string }): React.JSX.Element {
  return <>{foundParts(text, query).map((part, index) => (part.found ? <mark key={index}>{part.text}</mark> : part.text))}</>;
}

export interface NoteLinesProps {
  readonly lines: readonly NoteLine[];
  readonly query?: string;
  /** What a press on a link that names this does; undefined where it leads nowhere, and its words are all it is. */
  readonly follow?: (link: string) => (() => void) | undefined;
}

function Piece({ piece: { text, strong, em, strike, code, link }, query, follow }: { readonly piece: NotePiece; readonly query: string; readonly follow: NoteLinesProps['follow'] }): React.JSX.Element {
  const onClick = link === undefined ? undefined : follow?.(link);
  let shown = <Found text={text} query={query} />;
  if (code) shown = <code>{shown}</code>;
  if (onClick) shown = <button type="button" className="atlas-note-lines__link" onClick={onClick}>{shown}</button>;
  if (strike) shown = <s>{shown}</s>;
  if (em) shown = <em>{shown}</em>;
  return strong ? <strong>{shown}</strong> : shown;
}

function Mark({ kind, rank }: NoteLine): React.ReactNode {
  if (kind === 'bullet') return '•';
  if (kind === 'number') return `${rank}.`;
  return rank === 1 ? <SquareCheck /> : <Square />;
}

/** The lines of a player's note, built as elements from its text and never as markup; spans, since a card that shows them is a button. */
export function NoteLines({ lines, query = '', follow }: NoteLinesProps): React.JSX.Element[] {
  return lines.map((line, index) => (
    <span
      key={index} className="atlas-note-lines__line" data-kind={line.kind} data-parted={line.parted || undefined}
      {...(line.kind === 'heading' && { role: 'heading', 'aria-level': Math.min(line.rank + 3, 6), 'data-rank': line.rank })}
      style={line.depth > 0 ? { '--atlas-note-depth': line.depth } as React.CSSProperties : undefined}
    >
      {line.kind !== 'heading' && line.kind !== 'para' && <span aria-hidden="true" className="atlas-note-lines__mark"><Mark {...line} /></span>}
      <span>{line.pieces.map((piece, at) => <Piece key={at} piece={piece} query={query} follow={follow} />)}</span>
    </span>
  ));
}
