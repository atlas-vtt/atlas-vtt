import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import { formatDay, t } from '../../../i18n';
import type { DraftToken } from '../../../scanJob/book/bookDraft';
import type { Missing } from '../../../scanJob/book/missingParts';
import type { FieldValue } from '../../../atlasModel/statblocks/model/templateTypes';
import { Button, LabelTooltip } from '../../common/primitives';
import { BackgroundButton, TouchUpButton } from '../../cut/CutButtons';
import { point, type CutOwner } from '../../cut/cutStage';
import { useCutStage, useFigureOutcome } from '../../cut/useCut';
import { useBookName, useBookSession } from '../../panel/PanelContext';
import { usePageNumbers } from '../../read/PageNumbersContext';
import { focusPages } from '../../read/pagesFocus';
import { useBookView } from './BookContext';
import { CropToken, TokenArt } from './CropToken';
import { LooseText } from './LooseText';

/** A name is one line, however it is wrapped or pasted. */
const oneLine = (text: string): FieldValue => text.replace(/\s*[\r\n]+\s*/g, ' ');

interface TokenRowProps {
  readonly token: DraftToken;
  readonly inView: boolean;
  /** When it was imported, `null` where that was not written down; none while the next import takes it. */
  readonly importedAt: number | null | undefined;
  /** What the user does not have of it, though it was imported. */
  readonly missing: Missing | null;
  readonly top: number;
  readonly onShow: (page: number) => void;
  /** `statblock`: the one it was drawn for, as its own name is given back to it. */
  readonly onRename: (id: string, name: string, statblock?: string) => void;
  /** The name of token `id` is being typed; `null` once it is not. */
  readonly onNaming: (id: string | null) => void;
  readonly onRemove: (id: string) => void;
  readonly onAgain: (id: string) => void;
}

/** Under a token's name: that no figure was found in its square, else the page it is from, where the name does not say it, or is too long to be read to its end, where it would. */
function TokenTold({ token, importedAt, missing }: Pick<TokenRowProps, 'token' | 'importedAt' | 'missing'>): React.JSX.Element {
  const none = useFigureOutcome(token.crop) === 'none';
  const page = usePageNumbers().label(token.crop.page);
  const named = t('book.token.fromPage', { book: useBookName(), page });
  const own = useRef<HTMLSpanElement>(null);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const name = own.current?.parentElement?.querySelector('.asi-token-row__name');
    if (name) setCut(name.scrollHeight > name.clientHeight + 1);
  }, [token.name]);
  const where = none ? t('cut.none') : token.name.startsWith(named) && !cut ? null : t('book.pageLabel', { page });
  return <span ref={own} className="asi-token-row__told">{[where, typeof importedAt === 'number' ? formatDay(importedAt) : null, missing === 'deleted' ? t('list.deleted') : null].filter((said) => said !== null).join(' · ')}</span>;
}

/** What can be done with a token's figure, each in a place of its own, whether it applies or not. */
function TokenFigure({ token, owner }: { readonly token: DraftToken; readonly owner: CutOwner }): React.JSX.Element {
  return (
    <span className="asi-token-row__figure">
      <BackgroundButton owner={owner} crop={token.crop} className="asi-token-row__act" />
      <TouchUpButton owner={owner} crop={token.crop} className="asi-token-row__act" />
    </span>
  );
}

/**
 * A token's picture and its name, which is typed where it stands, over what can be done with its figure, whose outline
 * shows on its page while the row is pointed at; and its removal. Off the pages in view, its picture leads to its page.
 */
export const TokenRow = React.memo(function TokenRow({ token, inView, importedAt, missing, top, onShow, onRename, onNaming, onRemove, onAgain }: TokenRowProps): React.JSX.Element {
  const [remove, again] = [t('book.token.remove'), t('list.again')];
  const show = t('book.token.show', { page: usePageNumbers().label(token.crop.page) });
  const art = <CropToken token={token} label={token.name} />;
  // The name is kept with every key, so Escape puts back the one the field had when the typing began.
  const before = useRef(token);
  const rename = (name: string, statblock?: string): void => onRename(token.id, name, statblock);
  const { stage } = useBookView();
  const { figures } = useBookSession();
  const arriving = useCutStage((state) => state.arriving.includes(token.id));
  const owner = useMemo((): CutOwner => ({ kind: 'token', id: token.id }), [token.id]);
  useEffect(() => () => point(stage, owner, false), [stage, owner]);
  const named = useCutStage((state) => state.named === token.id);
  return (
    <div
      className="asi-token-row"
      data-token={token.id}
      data-done={importedAt !== undefined || undefined}
      data-arriving={arriving || undefined}
      data-named={named || undefined}
      style={{ transform: `translateY(${top}px)` }}
      onPointerEnter={() => point(stage, owner, true)}
      onPointerLeave={() => point(stage, owner, false)}
    >
      {/* One element whether its page is in view or not: a picture put in a new place is drawn anew and fades in. */}
      <LabelTooltip label={show} shown={!inView}>
        <button type="button" className="asi-token-row__show" aria-label={show} disabled={inView} onClick={() => onShow(token.crop.page)}>{art}</button>
      </LabelTooltip>
      <LooseText
        bare
        multiline
        value={token.name}
        parse={oneLine}
        label={t('book.token.name')}
        placeholder={t('book.token.unnamed')}
        className="asi-token-row__name"
        onChange={(name) => rename(typeof name === 'string' ? name : '')}
        onFocus={() => {
          before.current = token;
          onNaming(token.id);
        }}
        onBlur={() => onNaming(null)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== 'Escape') return;
          // Escape here gives the typing up; it closes no book.
          event.preventDefault();
          event.stopPropagation();
          if (event.key === 'Escape') rename(before.current.name, before.current.statblock);
          focusPages(event.currentTarget);
        }}
      />
      <TokenTold token={token} importedAt={importedAt} missing={missing} />
      {figures && <TokenFigure token={token} owner={owner} />}
      {missing !== null && (
        <LabelTooltip label={again}>
          <Button type="button" variant="ghost" size="icon" className="asi-token-row__again" aria-label={again} onClick={() => onAgain(token.id)}><RotateCcw aria-hidden /></Button>
        </LabelTooltip>
      )}
      <LabelTooltip label={remove}>
        <Button type="button" variant="ghost" size="icon" className="asi-book-field__icon asi-token-row__remove" aria-label={remove} onClick={() => onRemove(token.id)}><X aria-hidden /></Button>
      </LabelTooltip>
    </div>
  );
});

/** The list while it has no token: the ring the first one will land in, in its place, and how it comes there. */
export function EmptyTokens({ says }: { readonly says: string }): React.JSX.Element {
  return (
    <div className="asi-token-row asi-token-row--empty">
      <TokenArt />
      <p className="asi-token-row__empty">
        <span>{says}</span>
        <span className="asi-muted">{t('cut.emptyHint')}</span>
      </p>
    </div>
  );
}
