import React, { useEffect, useMemo, useRef } from 'react';
import { RotateCcw, ScrollText, X } from 'lucide-react';
import { t } from '../../../i18n';
import type { Missing } from '../../../scanJob/book/missingParts';
import type { GridToken } from '../../../scanJob/book/tokenGrid';
import { statblockName } from '../../../scanJob/scanJobTypes';
import { Button, LabelTooltip } from '../../common/primitives';
import { point, type CutOwner } from '../../cut/cutStage';
import { useCutStage, useFigureOutcome } from '../../cut/useCut';
import { focusPages } from '../../read/pagesFocus';
import { useBookView } from './BookContext';
import { CropToken, TokenArt } from './CropToken';
import { StatblockArt } from './ImportRow';
import { TokenName } from './TokenName';

interface TokenCellProps {
  readonly of: GridToken;
  /** An import made it as it stands. */
  readonly done: boolean;
  /** What the user does not have of it, though it was imported. */
  readonly missing: Missing | null;
  /** Its place among the `columns` of its row, and the row's. */
  readonly column: number;
  readonly columns: number;
  readonly top: number;
  readonly onOpen: (key: string) => void;
  /** `statblock`: the one it was drawn for, as its own name is given back to it. */
  readonly onRename: (id: string, name: string, statblock?: string) => void;
  /** The name of token `id` is being typed; `null` once it is not. */
  readonly onNaming: (id: string | null) => void;
  readonly onRemove: (id: string) => void;
  readonly onAgain: (id: string) => void;
}

/** What the squares on the pages know the token as. */
export const ownerOf = (of: GridToken): CutOwner => (of.kind === 'token' ? { kind: 'token', id: of.token.id } : { kind: 'art', statblockId: of.statblock.id });

/** What the token is called: one made of a statblock's art goes by its name. */
export const nameOf = (of: GridToken): string => (of.kind === 'token' ? of.token.name : statblockName(of.statblock) ?? '');

/**
 * A token in the grid: its picture, which opens it, and its name under it, typed where it stands; one of a statblock's
 * art goes by the statblock's. A sheet in its corner, clear of the picture, tells one that belongs to a statblock. Its
 * outline shows on its page while it is pointed at.
 */
export const TokenCell = React.memo(function TokenCell({ of, done, missing, column, columns, top, onOpen, onRename, onNaming, onRemove, onAgain }: TokenCellProps): React.JSX.Element {
  const { stage } = useBookView();
  const { key, statblock } = of;
  const id = of.kind === 'token' ? of.token.id : null;
  const name = nameOf(of).trim() || t(of.kind === 'token' ? 'book.token.unnamed' : 'scan.unnamed');
  const owner = useMemo(() => ownerOf(of), [of.kind, key]);
  useEffect(() => () => point(stage, owner, false), [stage, owner]);
  const arriving = useCutStage((state) => id !== null && state.arriving.includes(id));
  const named = useCutStage((state) => id !== null && state.named === id);
  const none = useFigureOutcome(of.crop) === 'none';
  const [open, remove, again, belongs] = [t('list.open', { name }), t('book.token.remove'), t('list.again'), statblock && t('book.token.ofStatblock', { name: statblockName(statblock) ?? t('scan.unnamed') })];
  const cell = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={cell}
      className="asi-token-cell"
      data-item={key}
      data-token={id ?? undefined}
      data-done={done || undefined}
      data-arriving={arriving || undefined}
      data-named={named || undefined}
      style={{ width: `${100 / columns}%`, transform: `translate(${column * 100}%, ${top}px)` }}
      onPointerEnter={() => point(stage, owner, true)}
      onPointerLeave={() => point(stage, owner, false)}
    >
      <button type="button" className="asi-token-cell__open" aria-label={open} onClick={() => onOpen(key)} />
      <span className="asi-token-cell__art">{of.kind === 'token' ? <CropToken token={of.token} label={name} /> : <StatblockArt statblock={of.statblock} drawn={null} made={null} name={name} onPick={null} />}</span>
      {of.kind === 'token'
        ? <TokenName token={of.token} className="asi-token-cell__name" onRename={onRename} onNaming={onNaming} onDone={() => { if (cell.current) focusPages(cell.current); }} />
        : <span className="asi-token-cell__name" data-still="">{name}</span>}
      {none && <span className="asi-token-cell__told">{t('cut.none')}</span>}
      {belongs !== null && missing === null && <LabelTooltip label={belongs}><span className="asi-token-cell__of" aria-label={belongs} role="img"><ScrollText aria-hidden /></span></LabelTooltip>}
      {missing !== null && id !== null && <LabelTooltip label={again}><Button type="button" variant="ghost" size="icon" className="asi-token-cell__again" aria-label={again} onClick={() => onAgain(id)}><RotateCcw aria-hidden /></Button></LabelTooltip>}
      {id !== null && <LabelTooltip label={remove}><Button type="button" variant="ghost" size="icon" className="asi-token-cell__remove" aria-label={remove} onClick={() => onRemove(id)}><X aria-hidden /></Button></LabelTooltip>}
    </div>
  );
});

/** The grid while it has no token: the ring the first one will land in, and how it comes there. */
export function EmptyTokens(): React.JSX.Element {
  return (
    <div className="asi-token-empty">
      <TokenArt />
      <p className="asi-token-empty__says">
        <span>{t('book.strip.noTokens')}</span>
        <span className="asi-muted">{t('cut.emptyHint')}</span>
      </p>
    </div>
  );
}
