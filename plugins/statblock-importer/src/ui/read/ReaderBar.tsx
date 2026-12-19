import React from 'react';
import { Link, PanelLeft } from 'lucide-react';
import { t } from '../../i18n';
import type { StatblockName } from '../../read/bookSearch';
import { pageSubpath } from '../../read/readerLinks';
import { Button, LabelTooltip } from '../common/primitives';
import { BookFind, type FindMark } from './BookFind';
import { BookmarkToggle } from './BookmarkButtons';
import { BookOnlyButton, PageSteps, ViewButtons } from './PageButtons';
import { usePages } from './PagesContext';
import { copyLink, dragLink } from './bookLinks';
import { useReader } from './ReaderContext';
import { ToolButtons } from '../tools/ToolButtons';
import type { ToolSide } from '../tools/readerTools';

/** Copies a link to the page in view, or drags it out: into a note, or onto Atlas's map as a pin. */
function PageLinkButton(): React.JSX.Element {
  const { viewer } = usePages();
  const { link } = useReader();
  const pageLink = (): string | null => link(pageSubpath(viewer.page), viewer.page);
  return (
    <LabelTooltip label={t('reader.copyPageLink')}>
      <Button type="button" variant="ghost" size="icon" aria-label={t('reader.copyPageLink')} draggable onDragStart={(event) => dragLink(event, pageLink())} onClick={() => copyLink(pageLink())}>
        <Link aria-hidden />
      </Button>
    </LabelTooltip>
  );
}

/**
 * The reader's bar: the side panel (a tool's list where one stands in it, `sideLabels`), the way through the pages,
 * the search, the bookmark, the page's link and the view, with book only in a floating panel while no tool is on, then
 * the book's tools.
 */
export function ReaderBar({ statblocks, floating, toolOn = false, side, sideLabels = null, onSide, onMark, onBookmarked }: { statblocks: readonly StatblockName[] | null; floating: boolean; toolOn?: boolean; side: boolean; sideLabels?: ToolSide | null; onSide: () => void; onMark: (mark: FindMark | null) => void; onBookmarked: (page: number) => void }): React.JSX.Element {
  const label = t(side ? sideLabels?.hide ?? 'reader.side.hide' : sideLabels?.show ?? 'reader.side.show');
  return (
    <div className="asi-book-bar asi-reader-bar">
      <LabelTooltip label={label}>
        <Button type="button" variant="ghost" size="icon" aria-label={label} aria-pressed={side} onClick={onSide}><PanelLeft aria-hidden /></Button>
      </LabelTooltip>
      <PageSteps />
      <BookFind statblocks={statblocks} onMark={onMark} />
      <BookmarkToggle onMarked={onBookmarked} />
      <PageLinkButton />
      <ViewButtons>{floating && <BookOnlyButton hidden={toolOn} />}</ViewButtons>
      <ToolButtons />
    </div>
  );
}
