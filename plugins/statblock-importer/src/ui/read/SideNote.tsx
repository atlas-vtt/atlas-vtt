import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { t } from '../../i18n';
import { charsPerLine, notePlain, noteStart, noteWindow } from '../../read/notePreview';
import { bestMatch } from '../../read/sideSearch';
import { MatchedText } from './MatchedText';

/** What the browser showed of a note's full text at one width: its visual line count and characters per line (`Infinity` where none wrapped). */
interface MeasuredNote {
  readonly width: number;
  readonly text: string;
  readonly lines: number;
  readonly chars: number;
}

/** Measures `shown` holding the full `text`; `null` where layout has no height (e.g. jsdom). */
function measureNote(shown: HTMLElement, text: string): MeasuredNote | null {
  const lineHeight = parseFloat(getComputedStyle(shown).lineHeight);
  if (!(lineHeight > 0) || shown.scrollHeight === 0) return null;
  const lines = Math.round(shown.scrollHeight / lineHeight);
  const chars = lines > text.split('\n').length ? charsPerLine(text, lines) : Infinity;
  return { width: shown.clientWidth, text, lines, chars };
}

/** Shared per-window ResizeObserver so 100+ highlight notes reuse one observer instead of creating one per note. */
interface SharedResizeObserver {
  readonly ctor: typeof ResizeObserver;
  readonly observer: ResizeObserver;
  readonly listeners: WeakMap<Element, () => void>;
}

const sharedObservers = new WeakMap<Window, SharedResizeObserver>();

function observeNoteResize(element: Element, onResize: () => void): (() => void) | undefined {
  const win = element.ownerDocument.defaultView;
  const RO = win && typeof win.ResizeObserver === 'function' ? win.ResizeObserver : typeof ResizeObserver === 'function' ? ResizeObserver : null;
  if (!RO) return undefined;
  if (!win) {
    const single = new RO(() => onResize());
    single.observe(element);
    return () => single.disconnect();
  }
  let shared = sharedObservers.get(win);
  if (!shared || shared.ctor !== RO) {
    const listeners = new WeakMap<Element, () => void>();
    const observer = new RO((entries) => {
      for (const entry of entries) listeners.get(entry.target)?.();
    });
    shared = { ctor: RO, observer, listeners };
    sharedObservers.set(win, shared);
  }
  shared.listeners.set(element, onResize);
  shared.observer.observe(element);
  return () => {
    shared.listeners.delete(element);
    shared.observer.unobserve(element);
  };
}

/**
 * Whether `element`'s text runs past the lines it is clamped to, kept as true as its width changes; and what the note's
 * full text measures at that width, deferred until `needMeasure` (expanded with full text) so collapsed notes avoid
 * `getComputedStyle` and extra renders on mount and sidebar resize.
 */
function useNoteLines(
  element: React.RefObject<HTMLElement | null>,
  clamped: boolean,
  needMeasure: boolean,
  hasMeasured: boolean,
  text: string,
  shownText: string,
  setMeasured: React.Dispatch<React.SetStateAction<MeasuredNote | null>>,
): boolean {
  const [clipped, setClipped] = useState(false);
  useLayoutEffect(() => {
    const shown = element.current;
    if (!shown) return undefined;
    const look = (): void => {
      const nextClipped = clamped && shown.scrollHeight > shown.clientHeight + 1;
      setClipped((previous) => (previous === nextClipped ? previous : nextClipped));
      if (!needMeasure && !hasMeasured) return;
      // Measured only on the full text: a window cut to the measure would otherwise measure itself again.
      setMeasured((current) => {
        if (needMeasure) return current && current.width === shown.clientWidth && current.text === text ? current : measureNote(shown, text);
        return current && current.width !== shown.clientWidth ? null : current;
      });
    };
    look();
    return observeNoteResize(shown, look);
  }, [element, clamped, needMeasure, hasMeasured, text, shownText, setMeasured]);
  return clipped;
}

/**
 * A highlight's note under its row in the side list: its words in a few lines, and a way to read all of it. Where a
 * search's `words` find something in it, it opens by itself with that set apart, a long note only around it, until
 * the user closes it; as the search clears, it is again as the user left it. A press on it goes to the highlight with its note open.
 */
export const SideNote = React.memo(function SideNote({ note, words, onGo }: { note: string; words: readonly string[]; onGo: () => void }): React.JSX.Element {
  const text = useMemo(() => notePlain(note), [note]);
  const found = useMemo(() => bestMatch(text, words) !== null, [text, words]);
  const [open, setOpen] = useState(false);
  // What the user chose during the search for these words; each word typed opens the note again.
  const [chosen, setChosen] = useState<{ readonly words: readonly string[]; readonly open: boolean } | null>(null);
  const byItself = found && chosen?.words !== words;
  const expanded = found ? byItself || (chosen?.open ?? false) : open;
  const shown = useRef<HTMLSpanElement>(null);
  const [measured, setMeasured] = useState<MeasuredNote | null>(null);
  const active = measured?.text === text ? measured : null;
  const cut = useMemo(() => (byItself ? noteWindow(text, words, active?.chars ?? null) : null), [byItself, text, words, active]);
  const collapsedStart = useMemo(() => noteStart(text, words), [text, words]);
  const start = expanded ? (cut?.start ?? 0) : collapsedStart;
  const end = cut?.end ?? text.length;
  const before = start > 0 ? '…' : '';
  const after = end < text.length ? '…' : '';
  const full = start === 0 && end === text.length;
  const shownText = `${before}${text.slice(start, end)}${after}`;
  const clipped = useNoteLines(shown, !expanded, expanded && full, measured !== null, text, shownText, setMeasured);
  const overflows = active ? active.lines > 3 : text.split('\n').length > 3;
  const canToggle = open || (found && chosen?.open === true) || clipped || collapsedStart > 0 || (expanded && (cut !== null || overflows));
  const toggle = (): void => {
    if (found) setChosen({ words, open: !expanded });
    else setOpen(!open);
  };
  return (
    <div className="asi-reader-side__note">
      <button type="button" className="asi-reader-side__note-go" onClick={onGo}>
        <span ref={shown} className="asi-reader-side__note-text" data-open={expanded || undefined}>
          {before}
          <MatchedText text={text.slice(start, end)} words={words} />
          {after}
        </span>
      </button>
      {canToggle && (
        <button type="button" className="asi-reader-side__note-more" aria-expanded={expanded} onClick={toggle}>
          {t(expanded ? 'reader.note.less' : 'reader.note.more')}
        </button>
      )}
    </div>
  );
});
