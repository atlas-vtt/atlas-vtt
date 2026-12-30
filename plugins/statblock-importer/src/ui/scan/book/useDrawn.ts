import type React from 'react';
import { useCallback, useRef } from 'react';
import { CUT } from '../../../cutOut/cutChoice';
import { t } from '../../../i18n';
import type { Crop } from '../../../scanJob/book/bookDraft';
import { nameFromBook } from '../../../tokens/nameFromBook';
import { drawnFor, freeTokenName } from '../../../scanJob/book/tokenName';
import { arrive, seek, type CutStage } from '../../cut/cutStage';
import { useBookName, usePanel } from '../../panel/PanelContext';
import { usePageNumbers } from '../../read/PageNumbersContext';
import { useBookWork } from '../useExtraction';
import { useDraft } from './BookContext';
import { firstLine } from './pointWords';
import type { Tool, ViewerAction } from './viewerState';
import type { WordCache } from './wordCache';

/**
 * Where a square or box drawn on a page goes, as the tool says: a statblock's frame, or a further part of the one the
 * tool was taken up for (`BookFrames`), which the strip then shows, the view staying where it is; a statblock's art; a new
 * token, that of the statblock below it, whose name it takes, else named, and always where the book makes tokens alone (`tokensOnly`) and shows
 * no statblock, after the book and the page it was drawn on, so it is found in Atlas's library by the book's name, until
 * the name the book prints for it is read. The square's background
 * is removed where the user last had it so, and a token's figure then comes into the list from its page (`FigureLifts`).
 */
export function useDrawn(tool: Tool, dispatch: React.Dispatch<ViewerAction>, words: WordCache, stage: CutStage, tokensOnly = false): (crop: Crop) => void {
  const work = useBookWork();
  const draft = useDraft();
  const book = useBookName();
  const { settings, session } = usePanel();
  const numbers = usePageNumbers();
  // The latest draft for the square handler, which the pages hold on to between renders.
  const latest = useRef(draft);
  latest.current = draft;
  const target = tool.kind === 'crop' ? tool.for : null;
  const boxing = tool.kind === 'box';
  const partOf = tool.kind === 'box' ? tool.partOf : null;
  return useCallback((square: Crop): void => {
    const { page, rect } = square;
    const crop: Crop = !boxing && session.figures && settings.getSnapshot().removeBackground ? { page, rect, cut: square.cut ?? CUT } : { page, rect };
    if (boxing) {
      const { frames } = work;
      if (partOf !== null) frames?.addPart(partOf, crop);
      dispatch({ type: 'boxed', id: partOf ?? frames?.box(crop, firstLine(words.known(crop.page), crop.rect)) ?? null });
      return;
    }
    if (!target) return;
    if (target.kind === 'art') {
      seek(stage, target);
      work.book.edit({ type: 'setArt', id: target.statblockId, art: { kind: 'crop', crop } });
    } else {
      const named = t('book.token.fromPage', { book, page: numbers.label(crop.page) });
      const fromPage = freeTokenName(latest.current.tokens, named, (count) => t('book.token.counted', { name: named, count }));
      const statblock = tokensOnly ? null : drawnFor(latest.current, crop);
      work.book.edit({ type: 'addToken', crop, name: statblock?.name ?? fromPage, ...(statblock ? { statblock: statblock.id } : {}) });
      const id = work.store.getState().draft?.tokens.at(-1)?.id;
      if (id !== undefined && crop.cut) arrive(stage, id, crop);
      if (id !== undefined && !statblock) {
        nameFromBook(session.figureNames, work.book, () => work.store.getState().draft, { id, name: fromPage, page: crop.page, rect: crop.rect }, (name, count) => t('book.token.counted', { name, count })).then(
          (given) => { if (given) stage.setState({ named: id }); },
          (error: unknown) => console.error('[Atlas Books] The name of a figure could not be read', error),
        );
      }
    }
    dispatch({ type: 'dragEnd' });
  }, [work, target, boxing, partOf, dispatch, words, tokensOnly, book, stage, settings, session, numbers]);
}
