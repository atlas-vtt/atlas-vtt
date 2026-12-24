import type React from 'react';
import { useCallback, useRef } from 'react';
import { t } from '../../../i18n';
import type { Crop } from '../../../scanJob/book/bookDraft';
import { freeTokenName, tokenName } from '../../../scanJob/book/tokenName';
import { useBookName } from '../../panel/PanelContext';
import { useBookWork } from '../useExtraction';
import { useDraft } from './BookContext';
import { teachBox } from './useTeaching';
import type { Tool, ViewerAction } from './viewerState';

/**
 * Where a square or box drawn on a page goes, as the tool says: a statblock the reading missed, read by itself; a
 * statblock taught, or the one asked about boxed anew; a statblock's art; a new token, named after the statblock below
 * it, else, and always where the book makes tokens alone (`tokensOnly`) and shows no statblock, after the book and the
 * page it was drawn on, so it is found in Atlas's library by the book's name. A statblock boxed whole
 * puts the box tool down, so Add statblock pressed again turns it on; a part drawn with Shift keeps it for the next part.
 */
export function useDrawn(tool: Tool, dispatch: React.Dispatch<ViewerAction>, tokensOnly = false): (crop: Crop) => void {
  const work = useBookWork();
  const draft = useDraft();
  const book = useBookName();
  // The latest draft for the square handler, which the pages hold on to between renders.
  const latest = useRef(draft);
  latest.current = draft;
  const target = tool.kind === 'crop' ? tool.for : tool.kind === 'box' ? tool.for : null;
  const shift = tool.kind === 'box' && tool.drag?.shift === true;
  return useCallback((crop: Crop): void => {
    if (!target) return;
    const { teacher } = work;
    if (target === 'add') void work.book.addStatblock(crop);
    else if (target === 'teach' || target === 'adjust') {
      if (teacher) void teachBox(teacher, target, crop, shift);
    } else if (target.kind === 'art') work.book.edit({ type: 'setArt', id: target.statblockId, art: { kind: 'crop', crop } });
    else {
      const named = t('book.token.fromPage', { book, page: crop.page + 1 });
      const fromPage = freeTokenName(latest.current.tokens, named, (count) => t('book.token.counted', { name: named, count }));
      work.book.edit({ type: 'addToken', crop, name: tokensOnly ? fromPage : tokenName(latest.current, crop, fromPage) });
    }
    dispatch({ type: 'dragEnd' });
    if ((target === 'teach' || target === 'adjust') && !shift) dispatch({ type: 'cancel' });
  }, [work, target, shift, dispatch, tokensOnly, book]);
}
