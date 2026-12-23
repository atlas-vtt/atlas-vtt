import type React from 'react';
import type { DraftStatblock } from '../../../scanJob/book/bookDraft';
import { markOf, shownDoubts } from '../../../scanJob/book/doubts';
import { changedKeys } from '../../../scanJob/book/fieldChanges';
import { doubtText } from '../../../scanJob/doubt';
import { useAtlas } from '../../panel/PanelContext';
import { useExtraction, useExtractionState } from '../useExtraction';
import { useBookView } from './BookContext';
import { openBoxMenu, templateChoices } from './boxMenu';

/** Opens a statblock box's right-click menu, made from the book as it is when it opens. */
export function useBoxMenu(statblock: DraftStatblock): (event: React.MouseEvent<HTMLElement>) => void {
  const extraction = useExtraction();
  const sheet = useAtlas()?.sheet ?? null;
  const { dispatch } = useBookView();
  const book = useExtractionState((state) => state.template);
  const templates = useExtractionState((state) => state.templates);
  return (event) => {
    const { id } = statblock;
    const bookId = book && !book.made ? book.template.id : null;
    // Doubts about values show on them in Atlas's sheet; the menu says those about none, or all without the sheet.
    const doubts = shownDoubts(statblock).filter((doubt) => markOf(doubt) === null || !sheet);
    openBoxMenu(event, {
      doubts: doubts.map(doubtText),
      templates: templateChoices(book?.template.name ?? '', bookId, templates ?? [], statblock.templateId),
      templateId: statblock.templateId,
      chooseTemplate: (templateId) => extraction.book.edit({ type: 'chooseTemplate', id, templateId }),
      pickArt: () => dispatch({ type: 'pickArt', statblockId: id }),
      removeArt: statblock.art ? () => extraction.book.edit({ type: 'setArt', id, art: null }) : null,
      reset: changedKeys(statblock).length > 0 ? () => extraction.book.edit({ type: 'resetFields', id }) : null,
    });
  };
}
