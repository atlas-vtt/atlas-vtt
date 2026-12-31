import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Menu } from 'obsidian';
import { t } from '../../../i18n';
import type { SaveScope } from '../../../scanJob/book/bookDraft';
import { waitingFor } from '../../../scanJob/book/importList';
import { Button, LabelTooltip } from '../../common/primitives';
import { WhyButton } from './WhyButton';
import { collectionGone, collectionsOf } from '../../../atlas/atlasLibrary';
import { chosenOf } from '../../../extract/importCollection';
import { useAtlas } from '../../panel/PanelContext';
import { useBookWork, useExtractionState } from '../useExtraction';
import { useDraft } from './BookContext';
import { asksOptionsFirst } from './importChoices';
import { templateQuestion } from './templateQuestion';

/**
 * The book's one way to import: Import takes what waits (`importList`), the ticked statblocks and the tokens, or in the
 * token tool (`of`) the tokens alone; beside it the dialog of the import's options, and the way to take back the last
 * import for as long as the book keeps it. A book never imported asks for its options first where they hold a choice not
 * yet made. A book that makes tokens alone (`tokensOnly`) has nothing else to import.
 */
export function ImportButton({ onOptions, onUndo, of = 'ticked', tokensOnly = false, bare = false }: { onOptions: () => void; onUndo: () => void; of?: SaveScope; tokensOnly?: boolean; bare?: boolean }): React.JSX.Element {
  const work = useBookWork();
  const draft = useDraft();
  const library = useAtlas()?.tokens ?? null;
  const hasLibrary = library !== null;
  const busy = useExtractionState((state) => state.saving.kind === 'saving');
  const waiting = waitingFor(draft, tokensOnly ? 'tokens' : of);
  // Without a statblock there are only the tokens to import, which need no template.
  const scope: SaveScope = waiting.statblocks.length > 0 ? 'ticked' : 'tokens';
  const ready = useExtractionState((state) => scope === 'tokens' || state.template !== null);
  const undoable = useExtractionState((state) => state.lastImport !== null);
  const lacks = useExtractionState((state) => scope === 'ticked' && !draft.schema && state.templates !== null && templateQuestion(draft, state.templates, state.fits, state.kindTemplates)?.kind === 'lacks');
  const nothing = waiting.statblocks.length + waiting.tokens.length > 0 ? null : t(of === 'ticked' && !tokensOnly ? 'book.import.noneTicked' : draft.tokens.length === 0 ? 'book.strip.noTokens' : 'list.allIn');
  const [menuOpen, setMenuOpen] = useState(false);
  const choose = (): void => {
    if (!tokensOnly) work.book.edit({ type: 'chooseScope', scope });
  };
  const options = (): void => {
    choose();
    onOptions();
  };
  const start = (): void => {
    choose();
    const gone = library !== null && draft.collectionId !== null && collectionGone(library, draft.collectionId);
    // Atlas's token creator asks for the collection itself, with the likely one chosen.
    const likely = tokensOnly && library?.makeWithUser && (gone || draft.collectionId === null) ? chosenOf(draft, collectionsOf(library), library, null) : null;
    if (likely !== null) work.book.edit({ type: 'chooseCollection', collectionId: likely });
    if (likely === null && asksOptionsFirst(draft, hasLibrary, lacks, gone)) onOptions();
    else void work.book.save();
  };
  const openMenu = (anchor: HTMLElement): void => {
    const menu = new Menu();
    menu.addItem((item) => item.setTitle(t('book.import.options')).onClick(options));
    if (undoable) menu.addItem((item) => item.setTitle(t('book.import.undo')).onClick(onUndo));
    const bounds = anchor.getBoundingClientRect();
    setMenuOpen(true);
    menu.onHide(() => setMenuOpen(false));
    menu.showAtPosition({ x: bounds.left, y: bounds.bottom }, anchor.doc);
  };
  const more = t('book.import.more');
  return (
    <div className="asi-book-bar__import">
      {nothing === null || busy
        ? <Button type="button" variant="default" size="sm" disabled={busy || !ready} onClick={start}>{t('book.import')}</Button>
        : <WhyButton variant="default" size="sm" why={nothing}>{t('book.import')}</WhyButton>}
      {!bare && <LabelTooltip label={more}>
        <Button type="button" variant="default" size="sm" className="asi-book-bar__import-more" aria-label={more} aria-haspopup="menu" aria-expanded={menuOpen} disabled={busy || !ready} onClick={(event) => openMenu(event.currentTarget.parentElement ?? event.currentTarget)}>
          <ChevronDown aria-hidden />
        </Button>
      </LabelTooltip>}
    </div>
  );
}
