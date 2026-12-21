import React, { useMemo } from 'react';
import { StickyNote } from 'lucide-react';
import { t } from '../../i18n';
import { notePlain } from '../../read/notePreview';
import { pageHighlightShapes } from '../../read/pageHighlightShapes';
import type { Highlight } from '../../read/readerTypes';
import { LabelTooltip } from '../common/primitives';
import type { PageSize } from './placed';
import { useReader } from './ReaderContext';

/** Maximum characters of the note shown in the badge's hover tooltip. */
const TIP_LIMIT = 72;

function noteTip(note: string): string {
  const plain = notePlain(note).replace(/\s+/g, ' ').trim();
  if (!plain) return t('reader.note.edit');
  return plain.length > TIP_LIMIT ? `${plain.slice(0, TIP_LIMIT - 1).trimEnd()}…` : plain;
}

/**
 * Constant-size sticky-note badges perched on the top-right corner of highlighted passages that carry a note.
 * Rendered outside the SVG multiply layer so the badge stays crisp on light, sepia, and dark pages, keeps one
 * legible size regardless of heading vs. body font size, and opens the highlight's popover on click.
 */
export function HighlightNoteBadges({ highlights, pageIndex, page }: { highlights: readonly Highlight[]; pageIndex: number; page: PageSize }): React.JSX.Element | null {
  const { focus, dispatchFocus } = useReader();
  const noted = useMemo(() => highlights.filter((each) => Boolean(each.note)), [highlights]);
  const drawn = useMemo(() => (noted.length > 0 ? pageHighlightShapes(noted) : []), [noted]);
  if (noted.length === 0 || page.width <= 0 || page.height <= 0) return null;
  return (
    <>
      {noted.map((highlight, at) => {
        const bounds = drawn[at]?.shapes[0]?.bounds ?? highlight.rects[0];
        if (!bounds) return null;
        const left = `${Math.min(100, Math.max(0, (bounds[2] / page.width) * 100))}%`;
        const top = `${Math.min(100, Math.max(0, (bounds[1] / page.height) * 100))}%`;
        const open = focus.kind === 'highlight' && focus.id === highlight.id;
        return (
          <LabelTooltip key={highlight.id} label={noteTip(highlight.note ?? '')}>
            <button
              type="button"
              className="asi-reader-note-badge"
              style={{ left, top }}
              data-color={highlight.color}
              data-open={open || undefined}
              aria-label={t('reader.note.edit')}
              onClick={() => dispatchFocus({ type: 'open', id: highlight.id, page: pageIndex })}
            >
              <StickyNote aria-hidden="true" />
            </button>
          </LabelTooltip>
        );
      })}
    </>
  );
}
