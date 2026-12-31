import React, { useMemo } from 'react';
import { SquareDashedMousePointer } from 'lucide-react';
import { t } from '../../../i18n';
import { importList } from '../../../scanJob/book/importList';
import type { StatblockPlace } from '../../../scanJob/book/nextStatblock';
import { statblockNames } from '../../../scanJob/scanJobTypes';
import { Button } from '../../common/primitives';
import { LibraryButton } from '../LibraryButton';
import { usePageCount } from '../../panel/PanelContext';
import { useExtractionState, useTeaches } from '../useExtraction';
import { BookBarMore } from './BookBarMore';
import { useBookView, useDraft } from './BookContext';
import { ImportButton } from './ImportButton';
import { BookFind } from '../../read/BookFind';
import { BookmarkButtons } from '../../read/BookmarkButtons';
import { PageSteps, ViewButtons } from '../../read/PageButtons';
import { checkBarRoom, checkBarText, teachBarText } from './teachTexts';
import { nextToCheckPlace } from './checkQueue';
import { useChecks } from './useChecks';

/**
 * The book's bar: the way back to the library, the way through the pages and to the next thing to check, the
 * search, the bookmarks, one page or two and the zoom, then at its end the way to draw a box around the next statblock
 * (its room kept while the strip is on the tokens), how much is left to check, how much waits for the import, and the one way to
 * import. Its menu (`BookBarMore`) changes the game system and lists the fixes; a narrow bar puts the bookmarks and the view
 * into it too, and goes on in another row where its controls still do not fit.
 */
export function BookBar({ onOptions, onSystem, onFixes, onUndo }: { onOptions: () => void; onSystem: () => void; onFixes?: () => void; onUndo: () => void }): React.JSX.Element {
  const teaches = useTeaches();
  const draft = useDraft();
  const { viewer, dispatch } = useBookView();
  const pageCount = usePageCount();
  const teach = useExtractionState((state) => state.teach);
  const { items } = useChecks();
  const toCheck = nextToCheckPlace(draft, viewer, { unseen: teach.result?.unseen ?? [], items });
  const turnTo = (place: StatblockPlace | null): void => {
    if (place) dispatch({ type: 'goto', page: place.page, pageCount, show: place.statblockId });
  };
  const names = useMemo(() => statblockNames(draft.statblocks), [draft.statblocks]);
  const { waiting } = importList(draft);
  const found = teaches ? teachBarText(teach.state, items.length) : checkBarText(items.length);
  return (
    <div className="asi-book-bar asi-book-bar--extract">
      <LibraryButton />
      <PageSteps>
        <Button type="button" variant="secondary" size="sm" disabled={toCheck === null} onClick={() => turnTo(toCheck)}>{t('book.nextToCheck')}</Button>
      </PageSteps>
      <BookFind statblocks={names} />
      <BookmarkButtons statblocks={names} />
      <ViewButtons />
      <BookBarMore onSystem={draft.schema ? null : onSystem} onFixes={teaches ? onFixes ?? null : null} />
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
        <span className="asi-book-bar__count">{t('list.count', { count: waiting.length })}</span>
        <ImportButton onOptions={onOptions} onUndo={onUndo} />
      </div>
    </div>
  );
}
