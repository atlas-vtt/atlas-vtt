import React from 'react';
import { BookOpen, ExternalLink, EyeOff, FileText, Replace } from 'lucide-react';
import type { App } from 'obsidian';
import { bookName } from '../../../books/bookTypes';
import { t } from '../../../i18n';
import { Button } from '../../../packages/components/primitives/button';
import { LabelTooltip } from '../../../packages/components/primitives/tooltip';
import { runInBackground } from '../../../utils/backgroundTask';
import { useAtlasStore } from '../../ViewStoreContext';
import { BookHost, NoteOrBookPicker, isBookPath, useShownBooks } from './linkedBooks';
import { NoteContent } from './NoteContent';

interface DMNotePaneProps {
  app: App;
  /** Its page has been shown: until then neither the note nor the picker is mounted. */
  shown: boolean;
  /** Put away to give the statblocks its room. It stays mounted: a book keeps its page, a note its place. */
  hidden: boolean;
  onHide: () => void;
  onNoteFocus: () => void;
  /** Closes the DM screen, then runs `then`: a book opens in its own panel once the screen has gone. */
  onCloseThen: (then: () => void) => void;
}

function HeaderAction({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }): React.JSX.Element {
  return (
    <LabelTooltip label={label}>
      <Button type="button" variant="ghost" size="icon" className="atlas-linked-note-action" onClick={onClick}>{children}</Button>
    </LabelTooltip>
  );
}

/**
 * Right side of the DM screen's first page: the note linked to this map, or a book, which the registered provider
 * shows in a box of the pane. A linked PDF is the library's book whose PDF lies at that path.
 */
export function DMNotePane({ app, shown, hidden, onHide, onNoteFocus, onCloseThen }: DMNotePaneProps): React.JSX.Element {
  const linkedPath = useAtlasStore((state) => state.dmNotePath);
  const setLinkedPath = useAtlasStore((state) => state.setDMNotePath);
  const { provider, books } = useShownBooks(app, shown);
  const linkedBook = isBookPath(linkedPath);
  const book = linkedBook ? books.find((each) => each.pdfPath === linkedPath) ?? null : null;
  const fileName = linkedPath?.split('/').pop()?.replace(/\.(md|pdf)$/i, '');
  const Icon = linkedBook ? BookOpen : FileText;

  const body = (): React.ReactNode => {
    if (!linkedPath) return <NoteOrBookPicker app={app} books={books} onSelect={setLinkedPath} />;
    if (!linkedBook) return <NoteContent notePath={linkedPath} app={app} onFocus={onNoteFocus} />;
    if (provider && book) return <BookHost provider={provider} bookId={book.id} />;
    return <p className="atlas-dm-book-missing">{t(provider ? 'dashboard.bookNotInLibrary' : 'dashboard.bookNeedsReader')}</p>;
  };

  return (
    <div className="atlas-dm-notes-section" hidden={hidden}>
      <div className="atlas-linked-note-header">
        <Icon className="atlas-linked-note-header-icon" />
        <div className="atlas-linked-note-header-text">
          <h3>{(book && bookName(book)) ?? fileName ?? t('dashboard.linkNote')}</h3>
          <p>{linkedPath ?? t('dashboard.pickNote')}</p>
        </div>
        <div className="atlas-linked-note-actions">
          {linkedPath && !linkedBook && (
            <HeaderAction label={t('dashboard.openNote')} onClick={() => runInBackground(app.workspace.openLinkText('', linkedPath, true), `Opening ${linkedPath}`, t('loot.openFailed'))}>
              <ExternalLink />
            </HeaderAction>
          )}
          {provider && book && (
            <HeaderAction label={t('am.menu.openBook')} onClick={() => onCloseThen(() => provider.open(book.id))}>
              <ExternalLink />
            </HeaderAction>
          )}
          {linkedPath && (
            <HeaderAction label={t('dashboard.linkOther')} onClick={() => setLinkedPath(null)}>
              <Replace />
            </HeaderAction>
          )}
          <HeaderAction label={linkedBook ? t('dashboard.hideBook') : t('dashboard.hideNote')} onClick={onHide}>
            <EyeOff />
          </HeaderAction>
        </div>
      </div>
      <div className="atlas-dm-notes-content">{shown && body()}</div>
    </div>
  );
}
