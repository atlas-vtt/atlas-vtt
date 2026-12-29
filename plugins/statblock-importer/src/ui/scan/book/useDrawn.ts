import type React from 'react';
import { useCallback, useRef } from 'react';
import { t } from '../../../i18n';
import type { Crop } from '../../../scanJob/book/bookDraft';
import { drawnFor, freeTokenName } from '../../../scanJob/book/tokenName';
import { useBookName } from '../../panel/PanelContext';
import { useBookWork } from '../useExtraction';
import { useDraft } from './BookContext';
import { firstLine } from './pointWords';
import type { Tool, ViewerAction } from './viewerState';
import type { WordCache } from './wordCache';

/**
 * Where a square or box drawn on a page goes, as the tool says: a statblock's frame, or a further part of the one the
 * tool was taken up for (`BookFrames`), which the strip then shows, the view staying where it is; a statblock's art; a new
 * token, that of the statblock below it, whose name it takes, else named, and always where the book makes tokens alone (`tokensOnly`) and shows
 * no statblock, after the book and the page it was drawn on, so it is found in Atlas's library by the book's name.
 */
export function useDrawn(tool: Tool, dispatch: React.Dispatch<ViewerAction>, words: WordCache, tokensOnly = false): (crop: Crop) => void {
  const work = useBookWork();
  const draft = useDraft();
  const book = useBookName();
  // The latest draft for the square handler, which the pages hold on to between renders.
  const latest = useRef(draft);
  latest.current = draft;
  const target = tool.kind === 'crop' ? tool.for : null;
  const boxing = tool.kind === 'box';
  const partOf = tool.kind === 'box' ? tool.partOf : null;
  return useCallback((crop: Crop): void => {
    if (boxing) {
      const { frames } = work;
      if (partOf !== null) frames?.addPart(partOf, crop);
      dispatch({ type: 'boxed', id: partOf ?? frames?.box(crop, firstLine(words.known(crop.page), crop.rect)) ?? null });
      return;
    }
    if (!target) return;
    if (target.kind === 'art') work.book.edit({ type: 'setArt', id: target.statblockId, art: { kind: 'crop', crop } });
    else {
      const named = t('book.token.fromPage', { book, page: crop.page + 1 });
      const fromPage = freeTokenName(latest.current.tokens, named, (count) => t('book.token.counted', { name: named, count }));
      const statblock = tokensOnly ? null : drawnFor(latest.current, crop);
      work.book.edit({ type: 'addToken', crop, name: statblock?.name ?? fromPage, ...(statblock ? { statblock: statblock.id } : {}) });
    }
    dispatch({ type: 'dragEnd' });
  }, [work, target, boxing, partOf, dispatch, words, tokensOnly, book]);
}
