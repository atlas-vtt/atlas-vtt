import React from 'react';
import { Check, TriangleAlert } from 'lucide-react';
import type { Rect } from '../../../geometry/rect';
import { t } from '../../../i18n';
import { editBox } from '../../../read/boxEdit';
import type { DraftArt } from '../../../scanJob/book/bookDraft';
import { shownDoubts } from '../../../scanJob/book/doubts';
import { boxesOf } from '../../../scanJob/book/ground';
import { statblockStatus } from '../../../scanJob/book/importList';
import type { StatblockPart } from '../../../scanJob/book/statblockParts';
import { statblockName } from '../../../scanJob/scanJobTypes';
import { LabelTooltip } from '../../common/primitives';
import { usePageCount } from '../../panel/PanelContext';
import { shownPages } from '../../read/pageView';
import { placed, type PageSize } from '../../read/placed';
import { useBookWork, useExtractionState, useOwnPrint, useTeaches } from '../useExtraction';
import { useBookView, useDraft } from './BookContext';
import { FrameActions } from './FrameActions';
import { FrameGrips } from './FrameGrips';
import { useStatblocksInView } from './shownStatblock';
import { useArtSrc } from './useBookArt';
import { useBoxMenu } from './useBoxMenu';
import { useMissing } from './useMissing';
import { sameOwner, type SquareOwner } from './viewerState';

/** A statblock's art at its box's corner, so the pages tell which statblock has which picture. */
function BoxArt({ art }: { art: DraftArt }): React.JSX.Element {
  const src = useArtSrc(art);
  return <span className="asi-book-box__art" aria-hidden="true">{src && <img src={src} alt="" draggable={false} decoding="async" />}</span>;
}

/**
 * One part of a statblock's frame on its page, quiet once it was imported as it stands. A click picks the statblock, which the strip then shows and whose frame
 * carries its grips and what can be done with it; the mark on its corner ticks or unticks it; the pointer over it only
 * lights it; a right-click offers its menu (`boxMenu`). A statblock set in several parts numbers each; one the last fix
 * changed carries a dot until it is shown.
 */
export function StatblockBox({ part, page }: { part: StatblockPart; page: PageSize }): React.JSX.Element {
  const work = useBookWork();
  const teaches = useTeaches();
  const own = useOwnPrint();
  const { viewer, dispatch } = useBookView();
  const pages = shownPages(viewer, usePageCount());
  const { statblock, main, at } = part;
  const openMenu = useBoxMenu(statblock, at);
  const name = statblockName(statblock) ?? t('scan.unnamed');
  const { id } = statblock;
  const imported = statblockStatus(useDraft(), statblock) === 'imported';
  const missing = useMissing();
  // One the user has takes no tick; one they changed and held back, or miss, does.
  const again = imported && main && missing('statblock', id) !== null;
  const settled = imported && !again && statblock.included;
  const art = main ? statblock.art : null;
  const shown = useStatblocksInView().shown?.id === id;
  const picked = shown && viewer.picked && viewer.tool.kind === 'browse';
  const doubts = main ? shownDoubts(statblock).length : 0;
  const changed = useExtractionState((state) => main && (state.teach.result?.unseen.includes(id) ?? false));
  const { parts } = boxesOf(statblock);
  const of: SquareOwner = { kind: 'frame', statblockId: id, part: at };
  const held = viewer.edit && sameOwner(viewer.edit.of, of) ? viewer.edit : null;
  const rect: Rect = held ? editBox(held.rect, held.grip, held.from, held.to, page, 'free') : part.rect;
  const place = placed(rect, page);
  // While a square or a frame of the pages is moved, nothing lies over it.
  const acts = picked && !viewer.edit && viewer.mark === null && at === parts.findLastIndex((each) => pages.includes(each.page));
  const pointed = { onPointerEnter: () => dispatch({ type: 'hover', id }), onPointerLeave: () => dispatch({ type: 'hover', id: null }), onContextMenu: openMenu };
  return (
    <>
      <div
        className="asi-book-box"
        style={place}
        data-included={(statblock.included && !imported) || undefined}
        data-imported={imported || undefined}
        data-hovered={viewer.hovered === id || undefined}
        data-shown={shown || undefined}
        data-picked={picked || undefined}
        data-words={own || undefined}
        data-art={art ? true : undefined}
        {...pointed}
      >
        <button type="button" className="asi-book-box__pick" data-statblock={id} aria-pressed={shown} aria-label={name} onClick={() => dispatch({ type: 'select', id })} />
        {main && (
          <LabelTooltip label={t(settled ? 'list.imported' : 'list.again')} shown={settled || again}>
            <button type="button" className="asi-book-box__tick" aria-disabled={settled || undefined} aria-pressed={statblock.included && !imported} aria-label={settled ? t('list.imported') : again ? t('list.again') : t('book.box.keep', { name })} onClick={settled ? undefined : () => work.book.edit(again ? { type: 'again', kind: 'statblock', id } : { type: 'toggle', id })}>
              {(statblock.included || imported) && <Check aria-hidden />}
            </button>
          </LabelTooltip>
        )}
        {doubts > 0 && (
          <span className="asi-book-box__doubt">
            <TriangleAlert aria-hidden />
            <span className="asi-visually-hidden">{t('book.doubts', { count: doubts })}</span>
          </span>
        )}
        {changed && (
          <span className="asi-book-box__changed">
            <span className="asi-visually-hidden">{t('fix.changedMark')}</span>
          </span>
        )}
        {art && <BoxArt art={art} />}
        {part.number !== null && <span className="asi-book-box__part" aria-hidden="true">{part.number}</span>}
        {/* The pages of a scanned book are read one box at a time: only a frame of one box is read anew as it is moved. */}
        {picked && (teaches || parts.length === 1) && <FrameGrips of={of} page={part.page} rect={part.rect} size={page} />}
      </div>
      {acts && (
        <div className="asi-book-box-over" style={place} {...pointed}>
          <FrameActions statblock={statblock} name={name} low={rect[3] / Math.max(1, page.height)} across={(rect[0] + rect[2]) / 2 / Math.max(1, page.width)} />
        </div>
      )}
    </>
  );
}
