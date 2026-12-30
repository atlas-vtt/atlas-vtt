import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Menu } from 'obsidian';
import { t, type MessageKey } from '../../../i18n';
import type { SaveScope } from '../../../scanJob/book/bookDraft';
import { Button, LabelTooltip } from '../../common/primitives';
import { WhyButton } from './WhyButton';
import { collectionGone, collectionsOf } from '../../../atlas/atlasLibrary';
import { chosenOf } from '../../../extract/importCollection';
import { useAtlas } from '../../panel/PanelContext';
import { useBookWork, useExtractionState } from '../useExtraction';
import { useDraft } from './BookContext';
import { asksOptionsFirst, importChoices } from './importChoices';
import { templateQuestion } from './templateQuestion';

const CHOICE_LABEL: Readonly<Record<SaveScope, MessageKey>> = { ticked: 'book.import.all', art: 'book.import.withArt', tokens: 'book.import.tokens' };
/** Why Import does nothing under a scope that holds nothing. */
const NOTHING_LABEL = { ticked: 'book.import.noneTicked', tokens: 'book.strip.noTokens' } as const satisfies Partial<Record<SaveScope, MessageKey>>;

/**
 * The book's one way to import: Import with the scope of the view it stands in (`scope`: every ticked statblock and the
 * tokens, or in the token tool the tokens alone), never one an earlier import took, and beside it the scopes for this
 * one import with how many statblocks each writes, the dialog of the import's options, and the way to take back the
 * last import for as long as the book keeps it. A book never imported asks for its options first where they hold a choice not yet made.
 * A book that makes tokens alone (`tokensOnly`) imports its tokens, and offers no scopes.
 */
export function ImportButton({ onOptions, onUndo, scope: usual = 'ticked', tokensOnly = false, bare = false }: { onOptions: () => void; onUndo: () => void; scope?: Exclude<SaveScope, 'art'>; tokensOnly?: boolean; bare?: boolean }): React.JSX.Element {
  const work = useBookWork();
  const draft = useDraft();
  const library = useAtlas()?.tokens ?? null;
  const hasLibrary = library !== null;
  const busy = useExtractionState((state) => state.saving.kind === 'saving');
  const ready = useExtractionState((state) => tokensOnly || state.template !== null);
  const undoable = useExtractionState((state) => state.lastImport !== null);
  const lacks = useExtractionState((state) => !tokensOnly && !draft.schema && state.templates !== null && templateQuestion(draft, state.templates, state.fits, state.kindTemplates)?.kind === 'lacks');
  const choices = tokensOnly ? [] : importChoices(draft);
  // Without a ticked statblock there are only the tokens to import.
  const main: SaveScope = usual === 'ticked' && choices.some((choice) => choice.scope === 'ticked' && choice.count > 0) ? 'ticked' : 'tokens';
  const empty = main === 'tokens' && draft.tokens.length === 0;
  const [menuOpen, setMenuOpen] = useState(false);
  const start = (scope: SaveScope): void => {
    if (!tokensOnly) work.book.edit({ type: 'chooseScope', scope });
    const gone = library !== null && draft.collectionId !== null && collectionGone(library, draft.collectionId);
    // Atlas's token creator asks for the collection itself, with the likely one chosen.
    const likely = tokensOnly && library?.makeWithUser && (gone || draft.collectionId === null) ? chosenOf(draft, collectionsOf(library), library, null) : null;
    if (likely !== null) work.book.edit({ type: 'chooseCollection', collectionId: likely });
    if (likely === null && asksOptionsFirst(draft, hasLibrary, lacks && scope !== 'tokens', gone)) onOptions();
    else void work.book.save();
  };
  const options = (): void => {
    if (!tokensOnly) work.book.edit({ type: 'chooseScope', scope: main });
    onOptions();
  };
  const openMenu = (anchor: HTMLElement): void => {
    const menu = new Menu();
    for (const choice of choices) {
      menu.addItem((item) => item.setTitle(t(CHOICE_LABEL[choice.scope], { count: choice.count })).setDisabled(choice.count === 0).onClick(() => start(choice.scope)));
    }
    if (choices.length > 0) menu.addSeparator();
    menu.addItem((item) => item.setTitle(t('book.import.options')).onClick(() => options()));
    if (undoable) menu.addItem((item) => item.setTitle(t('book.import.undo')).onClick(onUndo));
    const bounds = anchor.getBoundingClientRect();
    setMenuOpen(true);
    menu.onHide(() => setMenuOpen(false));
    menu.showAtPosition({ x: bounds.left, y: bounds.bottom }, anchor.doc);
  };
  const more = t('book.import.more');
  return (
    <div className="asi-book-bar__import">
      {tokensOnly || !empty || busy || !ready ? (
        <Button type="button" variant="default" size="sm" disabled={busy || !ready || empty} onClick={() => start(main)}>{t('book.import')}</Button>
      ) : <WhyButton variant="default" size="sm" why={t(NOTHING_LABEL[usual])}>{t('book.import')}</WhyButton>}
      {!bare && <LabelTooltip label={more}>
        <Button type="button" variant="default" size="sm" className="asi-book-bar__import-more" aria-label={more} aria-haspopup="menu" aria-expanded={menuOpen} disabled={busy || !ready} onClick={(event) => openMenu(event.currentTarget.parentElement ?? event.currentTarget)}>
          <ChevronDown aria-hidden />
        </Button>
      </LabelTooltip>}
    </div>
  );
}
