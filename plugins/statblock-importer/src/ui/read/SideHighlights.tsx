import { usePageNumbers } from './PageNumbersContext';
import React, { useMemo, useState } from 'react';
import { Pencil } from 'lucide-react';
import { useStore } from 'zustand';
import { unionAll } from '../../geometry/rect';
import { t } from '../../i18n';
import { userRectOf } from '../../read/readerGeometry';
import { notePlain } from '../../read/notePreview';
import { highlightSubpath } from '../../read/readerLinks';
import type { Highlight } from '../../read/readerTypes';
import { fold, matchesAll } from '../../read/sideSearch';
import { Button, LabelTooltip } from '../common/primitives';
import { useBookSession } from '../panel/PanelContext';
import { dragLink } from './bookLinks';
import { MatchedText } from './MatchedText';
import { NameField, useFocusAfterNaming } from './NameField';
import { useReader, type PagePlace } from './ReaderContext';
import { SideNote } from './SideNote';

/** A highlight's link: the page and its box in PDF user space, once the page's matrix is known. */
async function highlightLink(job: ReturnType<typeof useBookSession>, link: (subpath: string, page: number) => string | null, highlight: Highlight): Promise<string | null> {
  const toPage = await job.reader.page(highlight.page).then((page) => page.toPage, () => null);
  const box = unionAll(highlight.rects);
  const rect = box && toPage ? userRectOf(box, toPage) : null;
  return rect ? link(highlightSubpath(highlight.page, rect, highlight.color), highlight.page) : null;
}

interface HighlightRowProps {
  readonly highlight: Highlight;
  /** A search's words, set apart where its name shows them. */
  readonly words: readonly string[];
  readonly naming: boolean;
  /** Its link, made ready for a drag: worked out as the pointer or the focus reaches the row. */
  readonly link: string | null;
  readonly onPrepare: () => void;
  readonly onGo: () => void;
  /** Goes to the highlight with its note open. */
  readonly onNote: () => void;
  readonly onName: () => void;
  readonly onNamed: (name: string | null) => void;
}

/**
 * One highlight: its colour and its name (the user's, else its text), which lead to its place and drag out as its link,
 * or its name being typed; the way to rename it shows while the row is pointed at. Its note shows under it, on the same
 * ground: a press on the note goes to the highlight with the note open.
 */
function HighlightRow({ highlight, words, naming, link, onPrepare, onGo, onNote, onName, onNamed }: HighlightRowProps): React.JSX.Element {
  const focus = useFocusAfterNaming(naming);
  const rename = t('reader.highlights.rename');
  const swatch = <span className="asi-reader-side__swatch" aria-hidden="true" />;
  return (
    <div className="asi-book-marks__row asi-reader-side__highlight" data-color={highlight.color} data-naming={naming || undefined}>
      {naming ? (
        <div className="asi-reader-side__row asi-book-marks__naming">
          {swatch}
          <NameField
            given={highlight.name ?? ''}
            label={t('reader.highlights.name')}
            placeholder={highlight.text}
            onNamed={(name, by) => {
              focus.ended(by);
              onNamed(name);
            }}
          />
        </div>
      ) : (
        <button ref={focus.row} type="button" className="asi-reader-side__row" data-match={words.length > 0 ? '' : undefined} draggable onPointerEnter={onPrepare} onFocus={onPrepare} onDragStart={(event) => dragLink(event, link)} onClick={onGo}>
          {swatch}
          <span className="asi-reader-side__text"><MatchedText text={highlight.name ?? highlight.text} words={words} /></span>
        </button>
      )}
      {!naming && (
        <LabelTooltip label={rename}>
          <Button type="button" variant="ghost" size="icon" className="asi-book-marks__action" aria-label={rename} onClick={onName}><Pencil aria-hidden /></Button>
        </LabelTooltip>
      )}
      {highlight.note && <SideNote note={highlight.note} words={words} onGo={onNote} />}
    </div>
  );
}

/**
 * The highlights by page, those a search's `words` find in their name, their text or their note. One turns to its place and shows
 * where it is, without opening what a press on the highlight itself opens (its colours, its link, removing it).
 */
export function SideHighlights({ words, go }: { words: readonly string[]; go: (place: PagePlace) => void }): React.JSX.Element {
  const job = useBookSession();
  const { link } = useReader();
  const numbers = usePageNumbers();
  const highlights = useStore(job.reader.store, (record) => record.highlights);
  const [links, setLinks] = useState<ReadonlyMap<string, string | null>>(new Map());
  const [naming, setNaming] = useState<string | null>(null);
  const searchable = useMemo(() => [...highlights]
    .sort((a, b) => a.page - b.page || (a.rects[0]?.[1] ?? 0) - (b.rects[0]?.[1] ?? 0))
    .map((highlight) => ({ highlight, folded: [fold(highlight.name ?? ''), fold(highlight.text), fold(notePlain(highlight.note ?? ''))] })), [highlights]);
  if (highlights.length === 0) return <p className="asi-book-marks__empty">{t('reader.highlights.empty')}</p>;
  const sorted = searchable.filter((each) => matchesAll(each.folded, words)).map((each) => each.highlight);
  if (sorted.length === 0) return <p className="asi-book-marks__empty">{t('reader.side.search.none')}</p>;
  // A row's link is worked out as the pointer reaches it, so a drag has it at once.
  const prepare = (highlight: Highlight): void => {
    if (links.has(highlight.id)) return;
    void highlightLink(job, link, highlight).then((made) => setLinks((current) => new Map(current).set(highlight.id, made)));
  };
  return (
    <ul className="asi-reader-side__list">
      {sorted.map((highlight, index) => (
        <li key={highlight.id}>
          {(index === 0 || sorted[index - 1]?.page !== highlight.page) && <p className="asi-reader-side__heading">{t('book.find.page', { page: numbers.label(highlight.page) })}</p>}
          <HighlightRow
            highlight={highlight}
            words={words}
            naming={naming === highlight.id}
            link={links.get(highlight.id) ?? null}
            onPrepare={() => prepare(highlight)}
            onGo={() => go({ page: highlight.page, top: highlight.rects[0]?.[1] ?? null, focus: { type: 'flash', page: highlight.page, rects: highlight.rects } })}
            onNote={() => go({ page: highlight.page, top: highlight.rects[0]?.[1] ?? null, focus: { type: 'open', id: highlight.id, page: highlight.page } })}
            onName={() => setNaming(highlight.id)}
            onNamed={(name) => {
              if (name !== null) job.reader.edit({ type: 'nameHighlight', id: highlight.id, name });
              setNaming(null);
            }}
          />
        </li>
      ))}
    </ul>
  );
}
