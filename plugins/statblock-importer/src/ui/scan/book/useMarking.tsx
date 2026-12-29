import React, { useRef } from 'react';
import type { Rect } from '../../../geometry/rect';
import { rectFrom, type PagePoint } from '../../../read/spreads';
import type { PageSize } from '../../read/placed';
import { useBookView, useDraft } from './BookContext';
import { MarkChoice } from './MarkChoice';
import { markOver } from './markWords';
import { PointPreview } from './PointPreview';
import { pointedWords, type PageWord } from './pointWords';
import { wordsInside } from './markWords';

/** Moved this far, in screen pixels, a press on a statblock is a drag over its words, not a click that picks it. */
const DRAG = 4;

export interface Marking {
  readonly press: (event: React.PointerEvent) => void;
  readonly move: (event: React.PointerEvent) => void;
  readonly release: () => void;
  /** The drag let go over `rect`: the words it took are marked, for the user to say what they are. */
  readonly end: (rect: Rect) => void;
  /** The words under the drag, or the ones marked with the question about them. */
  readonly overlay: React.ReactNode;
}

interface MarkingPage {
  readonly page: number;
  readonly size: PageSize;
  /** `null` until the page's words are read. */
  readonly words: readonly PageWord[] | null;
  readonly at: (event: React.PointerEvent) => PagePoint;
}

/** A drag over the words of a statblock on a page: nothing arms it, as text is marked anywhere. */
export function useMarking({ page, size, words, at }: MarkingPage): Marking {
  const { viewer, dispatch } = useBookView();
  const draft = useDraft();
  const pressed = useRef<{ readonly id: string; readonly x: number; readonly y: number; readonly from: PagePoint } | null>(null);
  const { tool, mark } = viewer;
  const statblock = (id: string | undefined): (typeof draft.statblocks)[number] | undefined => draft.statblocks.find((each) => each.id === id);
  const drag = tool.kind === 'mark' && tool.drag.page === page ? tool.drag : null;
  const under = drag && tool.kind === 'mark' ? statblock(tool.statblockId) : undefined;
  const marked = mark?.page === page ? statblock(mark.statblockId) : undefined;
  let overlay: React.ReactNode = null;
  if (drag && under) {
    const rect = rectFrom(drag.origin, drag.to, size);
    overlay = <PointPreview drag={rect} pointed={pointedWords(wordsInside(words ?? [], page, under), page, rect)} text="" page={size} />;
  } else if (mark && marked) overlay = <MarkChoice key={JSON.stringify(mark)} mark={mark} statblock={marked} words={words ?? []} page={size} />;
  return {
    press: (event) => {
      const id = (event.target as HTMLElement).closest<HTMLElement>('.asi-book-box__pick')?.dataset.statblock;
      pressed.current = id === undefined ? null : { id, x: event.clientX, y: event.clientY, from: at(event) };
    },
    move: (event) => {
      const start = pressed.current;
      if (!start || Math.hypot(event.clientX - start.x, event.clientY - start.y) < DRAG) return;
      pressed.current = null;
      event.currentTarget.setPointerCapture(event.pointerId);
      dispatch({ type: 'markStart', statblockId: start.id, page, from: start.from, to: at(event) });
    },
    release: () => {
      pressed.current = null;
    },
    end: (rect) => {
      const over = tool.kind === 'mark' ? statblock(tool.statblockId) : undefined;
      dispatch({ type: 'marked', mark: over ? markOver(words ?? [], page, over, rect) : null });
    },
    overlay,
  };
}
