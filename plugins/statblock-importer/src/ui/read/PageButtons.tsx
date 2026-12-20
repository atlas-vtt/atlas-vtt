import React, { useRef, useSyncExternalStore } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, File, Fullscreen, Leaf, ZoomIn, ZoomOut } from 'lucide-react';
import { t } from '../../i18n';
import { viewCount, viewOf, type PageLayout } from '../../read/spreads';
import { Button, LabelTooltip } from '../common/primitives';
import { usePageCount, usePanel, useViewChoices } from '../panel/PanelContext';
import { useTools } from '../tools/ToolsContext';
import { usePages } from './PagesContext';
import { MAX_ZOOM, MIN_ZOOM, ZOOM_STEP } from './spreadZoom';
import { shownPages } from './pageView';
import { PageField } from './PageField';
import { usePageNumbers } from './PageNumbersContext';
import type { PageNumbers } from '../../read/pageNumbers';
import { useTwoPagesShortfall } from './useTwoPagesShortfall';

/** The page buttons both of a book's bars have: the way through the pages, one page or two, and the zoom. */

/** Where the viewer is by the file's count ("Pages 4–5 of 12"), and by the numbers the pages print where they print them ("Pages 112–113"). */
function pagesText(pages: readonly number[], total: number, numbers: PageNumbers): { readonly text: string; readonly file: string | null } {
  const first = pages[0];
  const last = pages.at(-1);
  if (first === undefined || last === undefined) return { text: '', file: null };
  if (!pages.every((page) => numbers.printed(page))) return { text: first === last ? t('book.page', { page: first + 1, total }) : t('book.pages', { first: first + 1, last: last + 1, total }), file: null };
  const file = first === last ? t('book.filePage', { page: first + 1, total }) : t('book.filePages', { first: first + 1, last: last + 1, total });
  return { text: first === last ? t('book.pageLabel', { page: numbers.label(first) }) : t('book.printedPages', { first: numbers.label(first), last: numbers.label(last) }), file };
}

/** The previous and next pages or spreads, and where the viewer is; `children` stand after them. */
export function PageSteps({ children }: { children?: React.ReactNode }): React.JSX.Element {
  const { viewer, dispatch } = usePages();
  const pageCount = usePageCount();
  const count = viewCount(pageCount, viewer.layout);
  const view = viewOf(viewer.page, viewer.layout);
  const numbers = usePageNumbers();
  const where = pagesText(shownPages(viewer, pageCount), pageCount, numbers);
  const step = viewer.layout === 'single' ? { previous: t('book.previousPage'), next: t('book.nextPage') } : { previous: t('book.previous'), next: t('book.next') };
  return (
    <div className="asi-book-bar__pages">
      <LabelTooltip label={step.previous}>
        <Button type="button" variant="ghost" size="icon" aria-label={step.previous} disabled={view <= 0} onClick={() => dispatch({ type: 'step', step: -1, pageCount })}><ChevronLeft aria-hidden /></Button>
      </LabelTooltip>
      <PageField text={where.text} file={where.file} />
      <LabelTooltip label={step.next}>
        <Button type="button" variant="ghost" size="icon" aria-label={step.next} disabled={view >= count - 1} onClick={() => dispatch({ type: 'step', step: 1, pageCount })}><ChevronRight aria-hidden /></Button>
      </LabelTooltip>
      {children}
    </div>
  );
}

/** The other of one page and two side by side, which the layout choice switches to; it holds for every book. */
export function otherLayout(layout: PageLayout): { readonly layout: PageLayout; readonly label: string } {
  return layout === 'single' ? { layout: 'spread', label: t('book.layout.spread') } : { layout: 'single', label: t('book.layout.single') };
}

export interface ZoomChoice {
  readonly kind: 'out' | 'in' | 'fit';
  readonly label: string;
  readonly zoom: number;
  readonly disabled: boolean;
}

/** Zoom out, zoom in and back to the size that fits, from `zoom`, each around the middle of the pages. */
export function zoomChoices(zoom: number): ZoomChoice[] {
  return [
    { kind: 'out', label: t('book.zoomOut'), zoom: zoom / ZOOM_STEP, disabled: zoom <= MIN_ZOOM },
    { kind: 'in', label: t('book.zoomIn'), zoom: zoom * ZOOM_STEP, disabled: zoom >= MAX_ZOOM },
    { kind: 'fit', label: t('book.zoomFit'), zoom: MIN_ZOOM, disabled: zoom <= MIN_ZOOM },
  ];
}

const ZOOM_ICON: Readonly<Record<ZoomChoice['kind'], React.JSX.Element>> = { out: <ZoomOut aria-hidden />, in: <ZoomIn aria-hidden />, fit: <Fullscreen aria-hidden /> };

/**
 * One page or two. Two pages in a floating panel too narrow for them widen the panel to hold them where the view has
 * the room; where it has not, the button is not pressable and says why.
 */
function LayoutButton(): React.JSX.Element {
  const { widen, canWiden } = usePanel();
  const choices = useViewChoices();
  const { viewer } = usePages();
  const anchor = useRef<HTMLButtonElement>(null);
  const shortfall = useTwoPagesShortfall(anchor);
  const other = otherLayout(viewer.layout);
  const widens = other.layout === 'spread' && shortfall > 0;
  const blocked = widens && !canWiden(shortfall);
  const label = blocked ? t('book.layout.noRoom') : other.label;
  const choose = (): void => {
    if (blocked) return;
    choices.setLayout(other.layout);
    if (widens) widen(shortfall);
  };
  return (
    <LabelTooltip label={label}>
      <Button ref={anchor} type="button" variant="ghost" size="icon" aria-label={label} aria-disabled={blocked || undefined} onClick={choose}>
        {other.layout === 'spread' ? <BookOpen aria-hidden /> : <File aria-hidden />}
      </Button>
    </LabelTooltip>
  );
}

/**
 * Only the book, its bars over the pages while the pointer is over the panel, or the bars above the pages; each book
 * keeps its own, and each view of a book its own while it is shown (`viewChoices.ts`). A tool works in the panel with its bars, so while one is on (`toolOn`) the book is out of Zen mode
 * and the button offers it: a press then leaves the tool and enters Zen mode. A compact reader's bar has no room for
 * it beside what the tool keeps there (`_reader-tools.scss`). A leaf, not the panel's full size arrows; filled while on.
 */
export function BookOnlyButton({ toolOn = false }: { toolOn?: boolean }): React.JSX.Element {
  const choices = useViewChoices();
  const tools = useTools();
  const chosen = useSyncExternalStore(choices.subscribe, choices.getSnapshot).zen;
  const bookOnly = chosen && !toolOn;
  const label = t(bookOnly ? 'reader.bookOnly.off' : 'reader.bookOnly.on');
  const press = (): void => {
    if (toolOn && tools?.active) tools.toggle(tools.active);
    choices.setZen(!bookOnly);
  };
  return (
    <LabelTooltip label={label}>
      <Button type="button" variant="ghost" size="icon" className="asi-zen-toggle" aria-label={label} aria-pressed={bookOnly} data-tool-on={toolOn || undefined} onClick={press}>
        <Leaf aria-hidden />
      </Button>
    </LabelTooltip>
  );
}

/** One page or two side by side, then the zoom; `children` stand after them. */
export function ViewButtons({ children }: { children?: React.ReactNode }): React.JSX.Element {
  const { viewer, dispatch } = usePages();
  return (
    <div className="asi-book-bar__zoom">
      <LayoutButton />
      {zoomChoices(viewer.zoom).map((choice) => (
        <LabelTooltip key={choice.kind} label={choice.label}>
          <Button type="button" variant="ghost" size="icon" className="asi-book-bar__zoom-step" aria-label={choice.label} disabled={choice.disabled} onClick={() => dispatch({ type: 'zoom', zoom: choice.zoom })}>{ZOOM_ICON[choice.kind]}</Button>
        </LabelTooltip>
      ))}
      {children}
    </div>
  );
}
