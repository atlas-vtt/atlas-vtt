import React, { useRef } from 'react';
import { Link, Trash2 } from 'lucide-react';
import { unionAll, type Rect } from '../../geometry/rect';
import { t } from '../../i18n';
import { userRectOf } from '../../read/readerGeometry';
import { highlightSubpath } from '../../read/readerLinks';
import { HIGHLIGHT_COLORS, type Highlight, type HighlightColor, type ReaderPage } from '../../read/readerTypes';
import { Button, LabelTooltip } from '../common/primitives';
import type { PageSize } from './placed';
import { useBookSession } from '../panel/PanelContext';
import { copyLink, dragLink } from './bookLinks';
import { highlightBeside } from './pageText';
import { useReader } from './ReaderContext';
import type { PageSelection } from './readerFocus';
import { useInsideView } from './useInsideView';

/** Below this share of the page's height a popover stands above its text rather than under it. */
const LOW = 0.8;

/** Where a popover stands: under the text it is about, or above it near the page's foot. */
function placeOf(rects: readonly Rect[], page: PageSize): React.CSSProperties {
  const box = unionAll(rects) ?? [0, 0, 0, 0];
  const share = (value: number, of: number): string => `${(value / Math.max(1, of)) * 100}%`;
  const below = box[3] / Math.max(1, page.height) < LOW;
  return below ? { left: share(box[0], page.width), top: share(box[3], page.height) } : { left: share(box[0], page.width), bottom: share(page.height - box[1], page.height) };
}

/** The link to `rects` on `pageIndex`, as a highlight of `color` or as selected text. */
function boxLink(link: (subpath: string, page: number) => string | null, data: ReaderPage, pageIndex: number, rects: readonly Rect[], color: HighlightColor | null): string | null {
  const box = unionAll(rects);
  const rect = box && data.toPage ? userRectOf(box, data.toPage) : null;
  return rect ? link(highlightSubpath(pageIndex, rect, color), pageIndex) : null;
}

function Colors({ chosen, onPick }: { chosen: HighlightColor | null; onPick: (color: HighlightColor) => void }): React.JSX.Element {
  return (
    <div className="asi-reader-popover__colors" role="group" aria-label={t('reader.highlight.colors')}>
      {HIGHLIGHT_COLORS.map((color) => (
        <LabelTooltip key={color} label={t(`reader.color.${color}`)}>
          <button type="button" className="asi-reader-popover__color" data-color={color} aria-label={t(`reader.color.${color}`)} aria-pressed={chosen === null ? undefined : chosen === color} onClick={() => onPick(color)} />
        </LabelTooltip>
      ))}
    </div>
  );
}

function LinkButton({ made }: { made: () => string | null }): React.JSX.Element {
  const label = t('reader.copyLink');
  return (
    <LabelTooltip label={label}>
      <Button type="button" variant="ghost" size="icon" className="asi-reader-popover__link" aria-label={label} draggable onDragStart={(event) => dragLink(event, made())} onClick={() => copyLink(made())}>
        <Link aria-hidden />
      </Button>
    </LabelTooltip>
  );
}

function newId(): string {
  return `highlight-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Text just selected: a colour makes it a highlight, and its link, an icon named by its tooltip, can be copied or dragged out. */
export function SelectionPopover({ selection, data, page }: { selection: PageSelection; data: ReaderPage; page: PageSize }): React.JSX.Element {
  const job = useBookSession();
  const { dispatchFocus, link } = useReader();
  const box = useRef<HTMLDivElement>(null);
  useInsideView(box);
  const highlight = (color: HighlightColor): void => {
    const over = job.reader.store.getState().highlights.flatMap((each) => {
      const left = each.page === selection.page ? highlightBeside(data, each, selection.rects) : null;
      return left ? [{ id: each.id, pieces: left }] : [];
    });
    job.reader.edit({ type: 'highlight', highlight: { id: newId(), page: selection.page, rects: selection.rects, text: selection.text, color, createdAt: Date.now() }, over });
    activeDocument.getSelection()?.removeAllRanges();
    dispatchFocus({ type: 'close' });
  };
  return (
    <div ref={box} className="asi-reader-popover" style={placeOf(selection.rects, page)} role="dialog" aria-label={t('reader.selection.label')}>
      <Colors chosen={null} onPick={highlight} />
      <div className="asi-reader-popover__actions">
        <LinkButton made={() => boxLink(link, data, selection.page, selection.rects, null)} />
      </div>
    </div>
  );
}

/**
 * A highlight clicked: its colour, then its actions, icons each named by its tooltip, in the order a selection's popover
 * has them: its link first, its removal last.
 */
export function HighlightPopover({ highlight, data, page }: { highlight: Highlight; data: ReaderPage; page: PageSize }): React.JSX.Element {
  const job = useBookSession();
  const { dispatchFocus, link } = useReader();
  const box = useRef<HTMLDivElement>(null);
  useInsideView(box);
  return (
    <div ref={box} className="asi-reader-popover" style={placeOf(highlight.rects, page)} role="dialog" aria-label={t('reader.highlight.label')}>
      <Colors chosen={highlight.color} onPick={(color) => job.reader.edit({ type: 'recolor', id: highlight.id, color })} />
      <div className="asi-reader-popover__actions">
        <LinkButton made={() => boxLink(link, data, highlight.page, highlight.rects, highlight.color)} />
        <LabelTooltip label={t('reader.highlight.remove')}>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t('reader.highlight.remove')}
            onClick={() => {
              job.reader.edit({ type: 'unhighlight', id: highlight.id });
              dispatchFocus({ type: 'removed', id: highlight.id });
            }}
          >
            <Trash2 aria-hidden />
          </Button>
        </LabelTooltip>
      </div>
    </div>
  );
}
