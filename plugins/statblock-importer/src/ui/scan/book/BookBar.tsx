import React, { useMemo } from 'react';
import { SquareDashedMousePointer } from 'lucide-react';
import { t } from '../../../i18n';
import { waitingFor } from '../../../scanJob/book/importList';
import { nextStatblock, type StatblockPlace } from '../../../scanJob/book/nextStatblock';
import { statblockNames } from '../../../scanJob/scanJobTypes';
import { Button, SegmentedControl } from '../../common/primitives';
import { LibraryButton } from '../LibraryButton';
import { usePageCount } from '../../panel/PanelContext';
import { useExtraction, useExtractionState, useTeaches } from '../useExtraction';
import { BookBarMore, type TickAll } from './BookBarMore';
import { WhyButton } from './WhyButton';
import { useBookView, useDraft } from './BookContext';
import { ImportButton } from './ImportButton';
import { BookFind } from '../../read/BookFind';
import { BookmarkButtons } from '../../read/BookmarkButtons';
import { PageSteps, ViewButtons } from '../../read/PageButtons';
import type { ViewerMode } from './viewerState';
import { checkBarRoom, checkBarText, teachBarText } from './teachTexts';
import { nextToCheckPlace } from './checkQueue';
import { useChecks } from './useChecks';

/**
 * The book's bar: the way back to the library, the mode, the way through the pages and to the next statblock and the next thing to check, the
 * search, the bookmarks, one page or two and the zoom, then at its end the way to add a statblock the reading missed
 * (its room kept in the tokens mode; on a book with text it teaches the book one statblock after another), how much
 * is left to check, how many statblocks are ticked with the ways to tick and to untick them all, and the one way to
 * import. Its menu (`BookBarMore`) changes the game system and lists the fixes; a narrow bar puts the bookmarks, the view and
 * the ticking into it too, and goes on in another row where its controls still do not fit.
 */
export function BookBar({ onOptions, onSystem, onFixes, onUndo }: { onOptions: () => void; onSystem: () => void; onFixes?: () => void; onUndo: () => void }): React.JSX.Element {
  const extraction = useExtraction();
  const teaches = useTeaches();
  const draft = useDraft();
  const { viewer, dispatch } = useBookView();
  const pageCount = usePageCount();
  const statblock = nextStatblock(draft, viewer);
  const teach = useExtractionState((state) => state.teach);
  const { asked, items } = useChecks();
  const toCheck = nextToCheckPlace(draft, viewer, { unseen: teach.result?.unseen ?? [], items, asked });
  const turnTo = (place: StatblockPlace | null): void => {
    if (place) dispatch({ type: 'goto', page: place.page, pageCount, show: place.statblockId });
  };
  const names = useMemo(() => statblockNames(draft.statblocks), [draft.statblocks]);
  const waiting = waitingFor(draft, 'ticked');
  const ticked = waiting.statblocks.length;
  const found = teaches ? teachBarText(teach.state, items.length, ticked > 0, draft.schema !== undefined) : checkBarText(items.length, ticked > 0);
  const tickAll: readonly TickAll[] = [
    { label: t('book.selectAll'), why: draft.statblocks.every(({ included }) => included) ? t('book.selectAll.none') : null, run: () => extraction.book.edit({ type: 'tickAll', included: true }) },
    { label: t('book.deselectAll'), why: draft.statblocks.every(({ included }) => !included) ? t('book.deselectAll.none') : null, run: () => extraction.book.edit({ type: 'tickAll', included: false }) },
  ];
  return (
    <div className="asi-book-bar asi-book-bar--extract">
      <LibraryButton />
      <SegmentedControl<ViewerMode>
        compact
        className="asi-book-bar__mode"
        ariaLabel={t('book.mode.label')}
        value={viewer.mode}
        onChange={(mode) => dispatch({ type: 'mode', mode })}
        options={[{ value: 'statblocks', label: t('book.mode.statblocks') }, { value: 'tokens', label: t('book.mode.tokens') }]}
      />
      <PageSteps>
        <Button type="button" variant="secondary" size="sm" disabled={statblock === null} onClick={() => turnTo(statblock)}>{t('book.nextStatblock')}</Button>
        <Button type="button" variant="secondary" size="sm" disabled={toCheck === null} onClick={() => turnTo(toCheck)}>{t('book.nextToCheck')}</Button>
      </PageSteps>
      <BookFind statblocks={names} />
      <BookmarkButtons statblocks={names} />
      <ViewButtons />
      <BookBarMore tickAll={tickAll} onSystem={draft.schema ? null : onSystem} onFixes={teaches ? onFixes ?? null : null} />
      <div className="asi-book-bar__actions">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="asi-book-bar__add"
          aria-pressed={viewer.tool.kind === 'box' && viewer.tool.partOf === null}
          data-hidden={viewer.mode !== 'statblocks' || undefined}
          aria-hidden={viewer.mode !== 'statblocks' || undefined}
          tabIndex={viewer.mode === 'statblocks' ? undefined : -1}
          onClick={() => dispatch(viewer.tool.kind === 'box' && viewer.tool.partOf === null ? { type: 'cancel' } : { type: 'addBox' })}
        >
          <SquareDashedMousePointer aria-hidden />{t('book.addStatblock')}
        </Button>
        <span className="asi-book-bar__teach" role="status" data-room={checkBarRoom(items.length)} data-busy={teach.state.phase.kind === 'reading' || undefined}>{found}</span>
        <span className="asi-book-bar__count">{t('list.count', { count: ticked + waiting.tokens.length })}</span>
        {tickAll.map((each) => <WhyButton key={each.label} variant="ghost" size="sm" className="asi-book-bar__tick-all" why={each.why} onClick={each.run}>{each.label}</WhyButton>)}
        <ImportButton onOptions={onOptions} onUndo={onUndo} />
      </div>
    </div>
  );
}
