import React, { useState } from 'react';
import { Ellipsis } from 'lucide-react';
import { Menu } from 'obsidian';
import { useStore } from 'zustand';
import { t } from '../../../i18n';
import { bookmarkEntries, bookmarkInView } from '../../../read/bookmarks';
import { statblockNames } from '../../../scanJob/scanJobTypes';
import { Button, LabelTooltip } from '../../common/primitives';
import { useBookSession, usePageCount, useViewChoices } from '../../panel/PanelContext';
import { shownPages } from '../../read/pageView';
import { useDraft } from './BookContext';
import { otherLayout, zoomChoices } from '../../read/PageButtons';
import { usePages } from '../../read/PagesContext';
import { useExtractionState } from '../useExtraction';
import { listedFixes } from './FixesDialog';

function below(anchor: HTMLElement): { x: number; y: number } {
  const bounds = anchor.getBoundingClientRect();
  return { x: bounds.left, y: bounds.bottom };
}

/** Select all or Deselect all, as the bar and its menu both offer it. */
export interface TickAll {
  readonly label: string;
  /** Why it does nothing now; `null` while it does. */
  readonly why: string | null;
  readonly run: () => void;
}

/** The bar's zoom group is hidden: the bar is narrow and its menu holds what it took out of its row (`_book-bar.scss`). */
function barIsNarrow(anchor: HTMLElement): boolean {
  const zoom = anchor.closest('.asi-book-bar')?.querySelector<HTMLElement>('.asi-book-bar__zoom');
  return zoom ? anchor.ownerDocument.defaultView?.getComputedStyle(zoom).display === 'none' : false;
}

/**
 * The book bar's menu: the game system the book is read for, where it is read for one, the fixes taught it, and what a narrow bar takes out of its row: the bookmark
 * of the page in view and the bookmarks to turn to, one page or two, the zoom, and Select all and Deselect all.
 */
export function BookBarMore({ tickAll, onSystem, onFixes }: { tickAll: readonly TickAll[]; onSystem: (() => void) | null; onFixes?: (() => void) | null }): React.JSX.Element {
  const job = useBookSession();
  const choices = useViewChoices();
  const draft = useDraft();
  const { viewer, dispatch } = usePages();
  const pageCount = usePageCount();
  const bookmarks = useStore(job.reader.store, (record) => record.bookmarks);
  const bookmarkNames = useStore(job.reader.store, (record) => record.bookmarkNames);
  const fixCount = listedFixes(useExtractionState((state) => state.teach.fixes)).length;
  const corrections = useExtractionState((state) => state.teach.corrections).length;
  const [menuOpen, setMenuOpen] = useState(false);

  const openMenu = (anchor: HTMLElement): void => {
    const menu = new Menu();
    if (onSystem) menu.addItem((item) => item.setTitle(t('book.system.menu')).onClick(onSystem));
    const made = draft.schema ? corrections : fixCount;
    if (onFixes && made > 0) menu.addItem((item) => item.setTitle(t('fix.list', { count: made })).onClick(onFixes));
    const show = (): void => {
      setMenuOpen(true);
      menu.onHide(() => setMenuOpen(false));
      menu.showAtPosition(below(anchor), anchor.doc);
    };
    if (!barIsNarrow(anchor)) {
      show();
      return;
    }
    menu.addSeparator();
    const inView = bookmarkInView(bookmarks, shownPages(viewer, pageCount));
    menu.addItem((item) => item.setTitle(t(inView.marked ? 'book.bookmarks.unmark' : 'book.bookmarks.mark')).onClick(() => job.reader.edit({ type: 'toggleBookmark', page: inView.page })));
    for (const entry of bookmarkEntries(bookmarks, bookmarkNames, statblockNames(draft.statblocks))) {
      const page = t('book.find.page', { page: entry.page + 1 });
      menu.addItem((item) => item.setTitle(entry.name === null ? page : `${page} · ${entry.name}`).onClick(() => dispatch({ type: 'goto', page: entry.page, pageCount })));
    }
    menu.addSeparator();
    const layout = otherLayout(viewer.layout);
    menu.addItem((item) => item.setTitle(layout.label).onClick(() => choices.setLayout(layout.layout)));
    for (const choice of zoomChoices(viewer.zoom)) {
      menu.addItem((item) => item.setTitle(choice.label).setDisabled(choice.disabled).onClick(() => dispatch({ type: 'zoom', zoom: choice.zoom })));
    }
    menu.addSeparator();
    for (const each of tickAll) menu.addItem((item) => item.setTitle(each.label).setDisabled(each.why !== null).onClick(each.run));
    show();
  };

  const label = t('book.more');
  return (
    <LabelTooltip label={label}>
      <Button type="button" variant="ghost" size="icon" className="asi-book-bar__more" aria-label={label} aria-haspopup="menu" aria-expanded={menuOpen} onClick={(event) => openMenu(event.currentTarget)}>
        <Ellipsis aria-hidden />
      </Button>
    </LabelTooltip>
  );
}
