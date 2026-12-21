import React, { useRef, useState } from 'react';
import { Link, StickyNote, Trash2 } from 'lucide-react';
import { unionAll, type Rect } from '../../geometry/rect';
import { t } from '../../i18n';
import { cropVisible, NO_CROP, type CropInsets } from '../../read/pageCrop';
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
import { HighlightNote, type HighlightNoteHandle } from './HighlightNote';
import { showUndoNotice } from '../notice/notices';

/** Below this share of the page's height a popover stands above its text rather than under it. */
const LOW = 0.8;

/** Where a popover stands: under the text it is about, or above it near the visible page's foot. */
function placeOf(rects: readonly Rect[], page: PageSize, crop: CropInsets = NO_CROP): React.CSSProperties {
  const box = unionAll(rects) ?? [0, 0, 0, 0];
  const visible = cropVisible(crop);
  const vWidth = Math.max(1, page.width * visible.width);
  const vHeight = Math.max(1, page.height * visible.height);
  const x0 = box[0] - crop.left * page.width;
  const y0 = box[1] - crop.top * page.height;
  const y1 = box[3] - crop.top * page.height;
  const share = (value: number, of: number): string => `${(value / of) * 100}%`;
  const below = y1 / vHeight < LOW;
  return below ? { left: share(x0, vWidth), top: share(y1, vHeight) } : { left: share(x0, vWidth), bottom: share(vHeight - y0, vHeight) };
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
export function SelectionPopover({ selection, data, page, crop = NO_CROP }: { selection: PageSelection; data: ReaderPage; page: PageSize; crop?: CropInsets }): React.JSX.Element {
  const job = useBookSession();
  const { dispatchFocus, link } = useReader();
  const box = useRef<HTMLDivElement>(null);
  useInsideView(box);
  const highlight = (color: HighlightColor): void => {
    const id = newId();
    const over = job.reader.store.getState().highlights.flatMap((each) => {
      const left = each.page === selection.page ? highlightBeside(data, each, selection.rects) : null;
      return left ? [{ id: each.id, pieces: left }] : [];
    });
    job.reader.edit({ type: 'highlight', highlight: { id, page: selection.page, rects: selection.rects, text: selection.text, color, createdAt: Date.now() }, over });
    activeDocument.getSelection()?.removeAllRanges();
    // Stay open on the new highlight so the user can add a note or adjust it without clicking the highlight again.
    dispatchFocus({ type: 'open', id, page: selection.page });
  };
  return (
    <div ref={box} className="asi-reader-popover" style={placeOf(selection.rects, page, crop)} role="dialog" aria-label={t('reader.selection.label')}>
      <div className="asi-reader-popover__row">
        <Colors chosen={null} onPick={highlight} />
        <div className="asi-reader-popover__actions">
          <LinkButton made={() => boxLink(link, data, selection.page, selection.rects, null)} />
        </div>
      </div>
    </div>
  );
}

/**
 * A highlight clicked: its colour, then its actions, icons each named by its tooltip, in the order a selection's popover
 * has them: its link first, its note, its removal last. Where the highlight has a note, its live editor stands under
 * them immediately (unfocused until clicked or focused from its button); an empty highlight opens it only on its button.
 */
export function HighlightPopover({ highlight, data, page, crop = NO_CROP }: { highlight: Highlight; data: ReaderPage; page: PageSize; crop?: CropInsets }): React.JSX.Element {
  const job = useBookSession();
  const { dispatchFocus, link } = useReader();
  const box = useRef<HTMLDivElement>(null);
  const noteHandle = useRef<HighlightNoteHandle>(null);
  const [open, setOpen] = useState<{ readonly id: string; readonly focus: boolean } | null>(null);
  useInsideView(box);
  const openHere = open?.id === highlight.id;
  const hasNote = Boolean(highlight.note);
  const showing = hasNote || openHere;
  const noteLabel = t(hasNote ? 'reader.note.edit' : 'reader.note.add');
  const toggleNote = (): void => {
    if (!showing) {
      setOpen({ id: highlight.id, focus: true });
    } else if (!hasNote) {
      setOpen(null);
    } else {
      noteHandle.current?.focus();
    }
  };
  const remove = (): void => {
    job.reader.edit({ type: 'unhighlight', id: highlight.id });
    dispatchFocus({ type: 'removed', id: highlight.id });
    // A note is never lost unasked: its highlight comes back, note and all, from the notice.
    if (highlight.note) showUndoNotice(t('reader.note.removed'), t('reader.note.undo'), () => job.reader.edit({ type: 'highlight', highlight }));
  };
  return (
    <div ref={box} className="asi-reader-popover" style={placeOf(highlight.rects, page, crop)} role="dialog" aria-label={t('reader.highlight.label')}>
      <div className="asi-reader-popover__row">
        <Colors chosen={highlight.color} onPick={(color) => job.reader.edit({ type: 'recolor', id: highlight.id, color })} />
        <div className="asi-reader-popover__actions">
          <LinkButton made={() => boxLink(link, data, highlight.page, highlight.rects, highlight.color)} />
          <LabelTooltip label={noteLabel}>
            <Button type="button" variant="ghost" size="icon" className="asi-reader-popover__note" aria-label={noteLabel} aria-pressed={showing} onClick={toggleNote}>
              <StickyNote aria-hidden />
            </Button>
          </LabelTooltip>
          <LabelTooltip label={t('reader.highlight.remove')}>
            <Button type="button" variant="ghost" size="icon" aria-label={t('reader.highlight.remove')} onClick={remove}>
              <Trash2 aria-hidden />
            </Button>
          </LabelTooltip>
        </div>
      </div>
      {showing && (
        <HighlightNote
          key={highlight.id}
          ref={noteHandle}
          note={highlight.note ?? ''}
          autoFocus={openHere && open.focus}
          onChange={(note) => job.reader.edit({ type: 'noteHighlight', id: highlight.id, note })}
          onFocus={() => setOpen((current) => (current?.id === highlight.id ? current : { id: highlight.id, focus: false }))}
          onEscape={() => {
            const live = job.reader.store.getState().highlights.find((each) => each.id === highlight.id);
            if (!(live ? live.note : highlight.note)) setOpen(null);
          }}
          onSave={() => void job.reader.save()}
        />
      )}
    </div>
  );
}
