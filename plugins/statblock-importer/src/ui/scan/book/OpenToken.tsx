import React, { useMemo, useRef } from 'react';
import { RotateCcw, ScrollText, X } from 'lucide-react';
import { formatDay, t } from '../../../i18n';
import { statblockStatus, tokenStatus } from '../../../scanJob/book/importList';
import type { GridToken } from '../../../scanJob/book/tokenGrid';
import { statblockName } from '../../../scanJob/scanJobTypes';
import { Button } from '../../common/primitives';
import { SCROLL_AREA } from '../../kit/scrollArea';
import { BackgroundButton, TouchUpButton } from '../../cut/CutButtons';
import { useFigureOutcome } from '../../cut/useCut';
import { useBookSession, usePageCount } from '../../panel/PanelContext';
import { usePageNumbers } from '../../read/PageNumbersContext';
import { shownPages } from '../../read/pageView';
import { focusPages } from '../../read/pagesFocus';
import { useBookWork } from '../useExtraction';
import { BackBar } from './BackBar';
import { useBookView, useDraft } from './BookContext';
import { CropToken, TokenArt, TokenRingPicture } from './CropToken';
import { nameOf, ownerOf } from './TokenCell';
import { TokenName } from './TokenName';
import { useArtSrc } from './useBookArt';
import { useMissing } from './useMissing';

/** The token drawn large: as the grid has it at once, and sharp over that as soon as it is drawn. */
function LargeToken({ of, name }: { readonly of: GridToken; readonly name: string }): React.JSX.Element {
  const src = useArtSrc(useMemo(() => ({ kind: 'crop', crop: of.crop }), [of.crop]));
  const sharp = src && <img src={src} alt="" draggable={false} decoding="async" />;
  return (
    <div className="asi-open-token__art">
      {of.kind === 'token' ? <CropToken token={of.token} label={name}>{sharp}</CropToken> : <TokenArt>{sharp}</TokenArt>}
    </div>
  );
}

/**
 * A token open in the strip: large, with its name, the statblock it belongs to, which opens from here, and what can be
 * done with its figure and with it; at its head the way back to the grid and the way to its page. `opens`: a statblock
 * can be opened beside these pages.
 */
export function OpenToken({ token: of, opens = true }: { readonly token: GridToken; readonly opens?: boolean }): React.JSX.Element {
  const { viewer, dispatch } = useBookView();
  const work = useBookWork();
  const draft = useDraft();
  const pageCount = usePageCount();
  const { figures } = useBookSession();
  const missing = useMissing();
  const body = useRef<HTMLDivElement>(null);
  const { page } = of.crop;
  const { statblock } = of;
  const id = of.kind === 'token' ? of.token.id : null;
  const name = nameOf(of).trim() || t(id === null ? 'scan.unnamed' : 'book.token.unnamed');
  const imported = (of.kind === 'token' ? tokenStatus(draft, of.token) : statblockStatus(draft, of.statblock)) === 'imported';
  const lacks = imported && id !== null ? missing('token', id) : null;
  const at = imported ? draft.imported[of.key]?.at ?? null : null;
  const none = useFigureOutcome(of.crop) === 'none';
  const told = [none ? t('cut.none') : null, imported ? t('list.imported') : null, at === null ? null : formatDay(at), lacks === 'deleted' ? t('list.deleted') : null].filter((said) => said !== null);
  const owner = useMemo(() => ownerOf(of), [of.kind, of.key]);
  return (
    <>
      <BackBar to={t('book.mode.tokens')}>
        <Button type="button" variant="ghost" size="sm" disabled={shownPages(viewer, pageCount).includes(page)} onClick={() => dispatch({ type: 'goto', page, pageCount })}>{t('book.pageLabel', { page: usePageNumbers().label(page) })}</Button>
      </BackBar>
      <TokenRingPicture className="asi-token-ring-picture">
        <div ref={body} className={`asi-book-strip__scroller asi-open-token ${SCROLL_AREA}`}>
          <LargeToken of={of} name={name} />
          {of.kind === 'token'
            ? <TokenName token={of.token} className="asi-open-token__name" onRename={(token, next, drawnFor) => work.book.edit({ type: 'renameToken', id: token, name: next, ...(drawnFor === undefined ? {} : { statblock: drawnFor }) })} onDone={() => { if (body.current) focusPages(body.current); }} />
            : <span className="asi-open-token__name" data-still="">{name}</span>}
          {told.length > 0 && <p className="asi-open-token__told">{told.join(' · ')}</p>}
          <div className="asi-open-token__acts">
            {statblock && opens && <Button type="button" variant="ghost" size="sm" onClick={() => dispatch({ type: 'open', id: statblock.id })}><ScrollText aria-hidden /><span>{t('book.token.ofStatblock', { name: statblockName(statblock) ?? t('scan.unnamed') })}</span></Button>}
            {figures && <BackgroundButton owner={owner} crop={of.crop} named />}
            {figures && <TouchUpButton owner={owner} crop={of.crop} named />}
            {lacks !== null && id !== null && <Button type="button" variant="ghost" size="sm" onClick={() => work.book.edit({ type: 'again', kind: 'token', id })}><RotateCcw aria-hidden /><span>{t('list.again')}</span></Button>}
            <Button type="button" variant="ghost" size="sm" onClick={() => work.book.edit(of.kind === 'token' ? { type: 'removeToken', id: of.token.id } : { type: 'setArt', id: of.statblock.id, art: null })}><X aria-hidden /><span>{t(id === null ? 'book.removeArt' : 'book.token.remove')}</span></Button>
          </div>
        </div>
      </TokenRingPicture>
    </>
  );
}
