import React, { useEffect } from 'react';
import { Link, PanelLeft } from 'lucide-react';
import { t } from '../../i18n';
import type { StatblockName } from '../../read/bookSearch';
import { pageSubpath } from '../../read/readerLinks';
import { Button, LabelTooltip } from '../common/primitives';
import { usePanel } from '../panel/PanelContext';
import { keyCapOf } from './bookKeys';
import { BookFind, type FindMark } from './BookFind';
import { BookmarkToggle } from './BookmarkButtons';
import { BookOnlyButton, PageSteps, ViewButtons } from './PageButtons';
import { PageDisplayMenu } from './PageDisplayMenu';
import { usePages } from './PagesContext';
import { copyLink, dragLink } from './bookLinks';
import { useReader } from './ReaderContext';
import { useBarHost } from '../tools/toolHosts';
import { WayBackButton } from './WayBackButton';
import { barMark } from '../../panels/zenBars';

/** Copies a link to the page in view, as L does, or drags it out: into a note, or onto Atlas's map as a pin. */
function PageLinkButton(): React.JSX.Element {
  const { keys } = usePanel();
  const { viewer } = usePages();
  const { link } = useReader();
  const page = viewer.page;
  const pageLink = (): string | null => link(pageSubpath(page), page);
  useEffect(() => keys.useAction('copyLink', () => {
    copyLink(link(pageSubpath(page), page));
    return true;
  }), [keys, link, page]);
  const label = t('reader.copyPageLinkKey', { key: keyCapOf('copyLink') });
  return (
    <LabelTooltip label={label}>
      <Button type="button" variant="ghost" size="icon" aria-label={label} draggable onDragStart={(event) => dragLink(event, pageLink())} onClick={() => copyLink(pageLink())}>
        <Link aria-hidden />
      </Button>
    </LabelTooltip>
  );
}

/**
 * The reader's bar: the side panel, the way through the pages and back after a jump, the search, the bookmark, the page's link and the view,
 * with Zen mode's switch in a floating panel, then at its end what the tool that is on keeps there
 * (`toolHosts`' bar: in a compact reader, the button of its panel at the right and its Import).
 */
export function ReaderBar({ statblocks, floating, toolOn = false, side, onSide, onMark, onBookmarked }: { statblocks: readonly StatblockName[] | null; floating: boolean; toolOn?: boolean; side: boolean; onSide: () => void; onMark: (mark: FindMark | null) => void; onBookmarked: (page: number) => void }): React.JSX.Element {
  const label = t(side ? 'reader.side.hide' : 'reader.side.show');
  const work = useBarHost();
  return (
    <div className="asi-book-bar asi-reader-bar" {...barMark('header')}>
      <LabelTooltip label={label}>
        <Button type="button" variant="ghost" size="icon" aria-label={label} aria-expanded={side} onClick={onSide}><PanelLeft aria-hidden /></Button>
      </LabelTooltip>
      <PageSteps>
        <WayBackButton />
      </PageSteps>
      <BookFind statblocks={statblocks} onMark={onMark} />
      <BookmarkToggle onMarked={onBookmarked} />
      <PageLinkButton />
      <PageDisplayMenu />
      <ViewButtons>{floating && <BookOnlyButton toolOn={toolOn} />}</ViewButtons>
      <div ref={work} className="asi-reader-bar__end" />
    </div>
  );
}
