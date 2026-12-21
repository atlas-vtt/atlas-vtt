import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { t } from '../../i18n';
import { notePlain, noteStart } from '../../read/notePreview';
import { MatchedText } from './MatchedText';

/** Whether `element`'s text runs past the lines it is clamped to, kept as true as its width changes. */
function useClipped(element: React.RefObject<HTMLElement | null>, watching: boolean, text: string): boolean {
  const [clipped, setClipped] = useState(false);
  useLayoutEffect(() => {
    const shown = element.current;
    if (!shown || !watching) return undefined;
    const look = (): void => setClipped(shown.scrollHeight > shown.clientHeight + 1);
    look();
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(look);
    sizes?.observe(shown);
    return () => sizes?.disconnect();
  }, [element, watching, text]);
  return clipped;
}

/**
 * A highlight's note under its row in the side list: its words in a few lines, those a search's `words` find set apart
 * and in view, and a way to read all of it. A press on it goes to the highlight with its note open.
 */
export function SideNote({ note, words, onGo }: { note: string; words: readonly string[]; onGo: () => void }): React.JSX.Element {
  const text = useMemo(() => notePlain(note), [note]);
  const start = useMemo(() => noteStart(text, words), [text, words]);
  const [open, setOpen] = useState(false);
  const shown = useRef<HTMLSpanElement>(null);
  const shownText = open ? text : text.slice(start);
  const clipped = useClipped(shown, !open, shownText);
  return (
    <div className="asi-reader-side__note">
      <button type="button" className="asi-reader-side__note-go" onClick={onGo}>
        <span ref={shown} className="asi-reader-side__note-text" data-open={open || undefined}>
          {!open && start > 0 && '…'}
          <MatchedText text={shownText} words={words} />
        </span>
      </button>
      {(open || clipped || start > 0) && (
        <button type="button" className="asi-reader-side__note-more" aria-expanded={open} onClick={() => setOpen(!open)}>
          {t(open ? 'reader.note.less' : 'reader.note.more')}
        </button>
      )}
    </div>
  );
}
